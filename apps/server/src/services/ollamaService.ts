import "reflect-metadata";
import { injectable } from 'inversify';
import { IOllamaService, DecisionCallOptions } from '../container/interfaces.js';
import langfuse from '../utils/langfuse.js';
import { config } from '../config/index.js';
import logger from '../utils/logger.js';
import { OllamaError } from '../utils/AppError.js';
import { StructuredOutputValidator } from '../utils/structuredOutput.js';
import * as z from 'zod';
import {
  DecisionQuestion,
  SystemOneResponse,
  SystemOneResponseSchema
} from '../utils/schemas.js';

export interface Message {
  role: string;
  content: string;
  images?: string[];
  /** Present on assistant messages that request tool calls (Ollama chat format). */
  tool_calls?: unknown[];
  /** Name of the tool a `role: 'tool'` message answers. */
  tool_name?: string;
}

/** Function tool definition passed to Ollama `/api/chat` `tools`. */
export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

/** One executed tool call, recorded on the trace/span and returned to the caller. */
export interface ToolCallRecord {
  name: string;
  arguments: Record<string, unknown>;
  resultBytes: number;
}

export interface ToolLoopResult<T> {
  result: T;
  toolCalls: ToolCallRecord[];
}

/**
 * Connection pool for Ollama API requests (issue #252).
 * A promise-based semaphore keyed by a unique connection id instead of an
 * operation name: concurrent calls that share an operation name each get their
 * own slot, releasing is idempotent, and waiters are woken by a release rather
 * than polling with a timer.
 */
export interface PooledConnection {
  id: number;
  controller: AbortController;
}

/** Maximum tool-calling rounds before the model is forced to answer. */
const MAX_TOOL_ROUNDS = 4;

export class OllamaConnectionPool {
  private connections = new Map<number, AbortController>();
  private waiters: Array<() => void> = [];
  private nextId = 1;

  constructor(private readonly maxConnections = 5) {}

  async getConnection(): Promise<PooledConnection> {
    while (this.connections.size >= this.maxConnections) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }

    const id = this.nextId++;
    const controller = new AbortController();
    this.connections.set(id, controller);

    return { id, controller };
  }

  releaseConnection(id: number): void {
    // Unknown or already released ids must not free another call's slot.
    if (!this.connections.delete(id)) {
      return;
    }
    const next = this.waiters.shift();
    next?.();
  }

  closeAll(): void {
    this.connections.forEach((controller) => controller.abort());
    this.connections.clear();
    // Wake every waiter; each re-checks the limit before taking a slot.
    const waiters = this.waiters;
    this.waiters = [];
    waiters.forEach((resolve) => resolve());
  }
}

@injectable()
export class OllamaService implements IOllamaService {
  private connectionPool = new OllamaConnectionPool();

  private getModelForOperation(operationName?: string): string {
    if (operationName?.includes('vision') || operationName?.includes('image')) {
      return config.ollama.models.vision;
    }

    // Resolve the model per pipeline operation (#237): the OLLAMA_MODEL_* env
    // vars are documented as per-step overrides, so honour them here.
    switch (this.getOperationType(operationName)) {
      case 'translation':
        return config.ollama.models.translation;
      case 'suggestion_generation':
        return config.ollama.models.suggestion;
      case 'intent_determination':
        return config.ollama.models.intent;
      case 'car_elaboration':
        return config.ollama.models.elaboration;
      default:
        return config.ollama.model;
    }
  }

  private getModelForDecision(operationName?: string): string {
    if (operationName?.includes('vision') || operationName?.includes('image')) {
      return config.ollama.decisionModels.vision;
    }
    if (operationName?.includes('judge')) {
      return config.ollama.decisionModels.judge;
    }
    return config.ollama.model;
  }

  private isCloudModelName(modelName?: string): boolean {
    return !!modelName && (modelName.endsWith(':cloud') || modelName.endsWith('-cloud'));
  }

  /**
   * Ollama Cloud answers an `/api/chat` request that has no `user` turn with
   * `done_reason: "load"` and an empty message (no generation at all). Some
   * pipeline steps build all-`system` prompts (e.g. elaboration), so for cloud
   * models we send the last system message as the user turn instead.
   */
  private withUserTurnForCloudModel(modelName: string, messages: Message[]): Message[] {
    if (!this.isCloudModelName(modelName) || messages.some((m) => m.role === 'user')) {
      return messages;
    }
    return messages.map((message, index) =>
      index === messages.length - 1 ? { ...message, role: 'user' } : message
    );
  }

  private getOperationType(operationName?: string): string {
    if (operationName?.includes('translate')) return 'translation';
    if (operationName?.includes('intent')) return 'intent_determination';
    if (operationName?.includes('suggestion')) return 'suggestion_generation';
    if (operationName?.includes('elaborate')) return 'car_elaboration';
    if (operationName?.includes('vision')) return 'image_verification';
    if (operationName?.includes('judge')) return 'judge_evaluation';
    return 'general';
  }

  parseJsonResponse(text: string): any {
    try {
      let cleaned = text.trim();
      if (cleaned.includes('```json')) {
        cleaned = cleaned.split('```json')[1].split('```')[0].trim();
      } else if (cleaned.includes('```')) {
        cleaned = cleaned.split('```')[1].split('```')[0].trim();
      }

      const jsonMatch = cleaned.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
      if (jsonMatch) {
        cleaned = jsonMatch[0];
      }

      return JSON.parse(cleaned);
    } catch (error) {
      logger.error('Failed to parse JSON response from Ollama', { text, error });
      throw new Error(`Failed to parse JSON: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
  }

  /**
   * Calls Ollama with structured output validation
   */
  async callOllamaStructured<T>(
    messages: Message[],
    schema: z.ZodType<T>,
    trace?: any,
    operationName?: string,
    modelOverride?: string
  ): Promise<T> {
    const model = modelOverride || this.getModelForOperation(operationName);
    const opName = operationName || `ollama_structured_${Date.now()}`;

    // Determine if using cloud or local Ollama
    const isCloud = config.ollama.cloudEnabled;
    const apiUrl = isCloud ? `${config.ollama.cloudUrl}/api/chat` : `${config.ollama.url}/api/chat`;

    const start = performance.now();
    let usageInfo: { input: number; output: number; total: number } | undefined;
    let schemaFailure: { parsed: unknown; issues: string[] } | undefined;
    let connectionId: number | undefined;

    try {
      logger.debug(`Calling Ollama API with structured output (${opName})`, { model, messageCount: messages.length, isCloud });
      const connection = await this.connectionPool.getConnection();
      connectionId = connection.id;
      const controller = connection.controller;

      const headers: Record<string, string> = { 'Content-Type': 'text/plain' };
      if (isCloud && config.ollama.cloudApiKey) {
        headers['Authorization'] = `Bearer ${config.ollama.cloudApiKey}`;
      }

      // Parse options from config
      let options: any;
      try {
        options = JSON.parse(config.ollama.options ?? '');
      } catch (error) {
        logger.error('Failed to parse OLLAMA_OPTIONS, using defaults', {
          error: String(error),
          optionsString: config.ollama.options
        });
        throw new OllamaError(`Ollama API no configuration`);
      }

      // Convert Zod schema to JSON schema for Ollama
      const jsonSchema = StructuredOutputValidator.convertSchema(schema);

      // Log the schema for debugging
      logger.debug('Generated JSON Schema', {
        schema: jsonSchema,
        schemaType: schema.constructor.name
      });

      const requestBody = {
        model: model,
        messages: this.withUserTurnForCloudModel(model, messages),
        options: options,
        stream: false,
        think: false,
        keep_alive: config.ollama.keepAlive,
        format: jsonSchema // Use the JSON schema as the format parameter
      };

      const sanitizedHeaders = { ...headers };
      if (sanitizedHeaders.Authorization) sanitizedHeaders.Authorization = '[REDACTED]';

      logger.debug('Ollama API Request (Structured)', {
        url: apiUrl,
        headers: sanitizedHeaders,
        body: { ...requestBody }, // Don't log full schema to keep logs clean
        isCloud: isCloud,
        model: model
      });

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(requestBody),
        signal: controller.signal
      });

      if (!response.ok) {
        let errorDetails = '';
        try {
          const errorData = await response.text();
          errorDetails = errorData;
        } catch (_e) {
          errorDetails = 'Unable to read error response body';
        }

        logger.error('Ollama API error details (Structured)', {
          status: response.status,
          statusText: response.statusText,
          url: apiUrl,
          error: errorDetails
        });

        throw new OllamaError(`Ollama API error: ${response.status} ${response.statusText}. Details: ${errorDetails}`);
      }

      const data: any = await response.json();
      const durationMs = performance.now() - start;
      const rawResult = data.message?.content || '';
      usageInfo = data.usage ? {
        input: data.usage.prompt_tokens || 0,
        output: data.usage.completion_tokens || 0,
        total: data.usage.total_tokens || 0,
      } : {
        input: data.prompt_eval_count || 0,
        output: data.eval_count || 0,
        total: (data.prompt_eval_count || 0) + (data.eval_count || 0)
      };

      // Parse the JSON response since we're relying on Ollama's format property
      const parsedResult = this.parseJsonResponse(rawResult);

      // The `format` hint is a request to the model, not a guarantee: validate the
      // payload against the caller's Zod schema before it flows downstream (#227).
      const validation = schema.safeParse(parsedResult);
      if (!validation.success) {
        const issues = validation.error.issues
          .slice(0, 5)
          .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`);
        logger.error('Ollama structured output failed schema validation', {
          operationName: opName,
          model,
          issues
        });
        // Recorded once by the catch block below, with the same fields as the
        // success generation (startTime/endTime/usage) plus the failed metadata.
        schemaFailure = { parsed: parsedResult, issues };
        throw new OllamaError(
          `Structured output for ${opName} failed schema validation: ${issues.join('; ')}`
        );
      }
      const result = validation.data;

      logger.debug('Ollama API Response (Structured)', {
        operationName: opName,
        status: response.status,
        statusText: response.statusText,
        url: apiUrl,
        result: rawResult,
        parsedResult: result,
        schema: schema
      });


      langfuse.generation({
        input: messages,
        output: result,
        traceId: trace?.id,
        name: operationName || 'ollama_structured_call',
        model: model,
        startTime: new Date(Date.now() - durationMs),
        endTime: new Date(),
        usage: usageInfo,
        metadata: {
          operationType: this.getOperationType(operationName),
          durationMs: Math.round(durationMs),
          structuredOutput: true,
          schemaValidation: 'passed'
        }
      });

      // Langfuse SDK batches traces and flushes on its own interval; flushing on
      // every structured call added a network round-trip per AI step (issue #253).
      // flushLangfuse() runs explicitly on graceful shutdown.

      return result as T;

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const failureDurationMs = performance.now() - start;

      langfuse.generation({
        input: messages,
        ...(schemaFailure ? { output: schemaFailure.parsed } : {}),
        traceId: trace?.id,
        name: operationName || 'ollama_structured_call',
        model: model,
        startTime: new Date(Date.now() - failureDurationMs),
        endTime: new Date(),
        ...(usageInfo ? { usage: usageInfo } : {}),
        level: "ERROR",
        statusMessage: errorMessage,
        metadata: {
          operationType: this.getOperationType(operationName),
          durationMs: Math.round(failureDurationMs),
          structuredOutput: true,
          ...(schemaFailure
            ? { schemaValidation: 'failed', validationIssues: schemaFailure.issues }
            : {})
        }
      });

      if (error instanceof OllamaError) throw error;
      throw new OllamaError(`Ollama Problem. ${errorMessage}`);
    } finally {
      if (connectionId !== undefined) {
        this.connectionPool.releaseConnection(connectionId);
      }
    }
  }

  /**
   * Runs a tool-calling loop and then a final structured-output call.
   *
   * Each round sends the conversation plus `tools` to `/api/chat`; when the
   * model answers with `tool_calls`, every call is executed through
   * `executeTool` and appended as a `role: 'tool'` message. Once the model stops
   * calling tools (or the round budget is spent) the accumulated conversation is
   * sent through `callOllamaStructured` so the answer still validates against
   * the caller's Zod schema.
   */
  async callOllamaWithTools<T>(
    messages: Message[],
    schema: z.ZodType<T>,
    tools: ToolDefinition[],
    executeTool: (name: string, args: Record<string, unknown>) => Promise<unknown>,
    trace?: any,
    operationName?: string,
    modelOverride?: string
  ): Promise<ToolLoopResult<T>> {
    const model = modelOverride || this.getModelForOperation(operationName);
    const opName = operationName || `ollama_tools_${Date.now()}`;
    const isCloud = config.ollama.cloudEnabled;
    const apiUrl = isCloud ? `${config.ollama.cloudUrl}/api/chat` : `${config.ollama.url}/api/chat`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (isCloud && config.ollama.cloudApiKey) {
      headers.Authorization = `Bearer ${config.ollama.cloudApiKey}`;
    }

    let options: any;
    try {
      options = JSON.parse(config.ollama.options ?? '');
    } catch {
      throw new OllamaError('Ollama API no configuration');
    }

    const convo: Message[] = [...messages];
    const toolCalls: ToolCallRecord[] = [];
    const started = performance.now();

    const post = async (body: Record<string, unknown>): Promise<any> => {
      const connection = await this.connectionPool.getConnection();
      try {
        const response = await fetch(apiUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: connection.controller.signal
        });
        if (!response.ok) {
          let details = '';
          try {
            details = await response.text();
          } catch {
            details = 'Unable to read error response body';
          }
          throw new OllamaError(`Ollama API error: ${response.status} ${response.statusText}. Details: ${details}`);
        }
        return await response.json();
      } finally {
        this.connectionPool.releaseConnection(connection.id);
      }
    };

    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const data = await post({
        model,
        messages: this.withUserTurnForCloudModel(model, convo),
        options,
        stream: false,
        think: false,
        keep_alive: config.ollama.keepAlive,
        tools
      });
      const message = data?.message ?? {};
      const calls: any[] = Array.isArray(message.tool_calls) ? message.tool_calls : [];
      if (calls.length === 0) break;

      convo.push({ role: 'assistant', content: message.content ?? '', tool_calls: message.tool_calls });
      for (const call of calls) {
        const name = String(call?.function?.name ?? '');
        let rawArgs = call?.function?.arguments ?? {};
        if (typeof rawArgs === 'string') {
          try {
            rawArgs = JSON.parse(rawArgs);
          } catch {
            rawArgs = {};
          }
        }
        const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
          ? (rawArgs as Record<string, unknown>)
          : {};
        let result: unknown;
        try {
          result = await executeTool(name, args);
        } catch (error) {
          result = { error: error instanceof Error ? error.message : String(error) };
        }
        const content = JSON.stringify(result ?? null);
        toolCalls.push({ name, arguments: args, resultBytes: content.length });
        convo.push({ role: 'tool', content, tool_name: name });
      }
    }

    const finalMessages: Message[] = [
      ...convo,
      {
        role: 'system',
        content: 'Produce the final answer now as a single JSON object that follows the required schema. Do not call tools again.'
      }
    ];
    const result = await this.callOllamaStructured<T>(finalMessages, schema, trace, operationName, model);
    const durationMs = performance.now() - started;

    langfuse.generation({
      input: messages,
      output: { toolCalls, result },
      traceId: trace?.id,
      name: `${opName}_tools`,
      model,
      startTime: new Date(Date.now() - durationMs),
      endTime: new Date(),
      metadata: {
        operationType: this.getOperationType(operationName),
        durationMs: Math.round(durationMs),
        toolCalls: toolCalls.length
      }
    });

    return { result, toolCalls };
  }

  /**
   * Calls an Ollama decision model through the System One API
   * (`POST /v1/systemone`). A decision model returns typed answers (choice,
   * yes/no probability, score) instead of generated text, so there is no JSON
   * to parse and no retry loop. The response is validated against
   * `SystemOneResponseSchema` before returning.
   */
  async callOllamaDecision(
    state: unknown,
    questions: Record<string, DecisionQuestion>,
    options: DecisionCallOptions = {}
  ): Promise<SystemOneResponse> {
    const opName = options.operationName || `ollama_decision_${Date.now()}`;
    const model = options.model || this.getModelForDecision(options.operationName);
    const isCloud = config.ollama.cloudEnabled;
    const apiUrl = isCloud ? `${config.ollama.cloudUrl}/v1/systemone` : `${config.ollama.url}/v1/systemone`;

    const start = performance.now();
    let usageInfo: { input: number; output: number; total: number } | undefined;
    const imageCount = options.images?.length ?? 0;
    let connectionId: number | undefined;

    try {
      logger.debug(`Calling Ollama decision API (${opName})`, {
        model,
        questionCount: Object.keys(questions).length,
        imageCount,
        isCloud
      });

      const connection = await this.connectionPool.getConnection();
      connectionId = connection.id;
      const controller = connection.controller;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (isCloud && config.ollama.cloudApiKey) {
        headers['Authorization'] = `Bearer ${config.ollama.cloudApiKey}`;
      }

      const requestBody: Record<string, unknown> = {
        model,
        state,
        questions,
        keep_alive: config.ollama.keepAlive
      };
      if (options.images && options.images.length > 0) {
        requestBody.images = options.images;
      }

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(requestBody),
        signal: controller.signal
      });

      if (!response.ok) {
        let errorDetails = '';
        try {
          errorDetails = await response.text();
        } catch (_e) {
          errorDetails = 'Unable to read error response body';
        }

        logger.error('Ollama decision API error details', {
          status: response.status,
          statusText: response.statusText,
          url: apiUrl,
          error: errorDetails
        });

        throw new OllamaError(`Ollama decision API error: ${response.status} ${response.statusText}. Details: ${errorDetails}`);
      }

      const data: unknown = await response.json();
      const validation = SystemOneResponseSchema.safeParse(data);
      if (!validation.success) {
        const issues = validation.error.issues
          .slice(0, 5)
          .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`);
        logger.error('Ollama decision output failed schema validation', {
          operationName: opName,
          model,
          issues
        });
        throw new OllamaError(`Decision output for ${opName} failed schema validation: ${issues.join('; ')}`);
      }

      const result = validation.data;
      const durationMs = performance.now() - start;
      usageInfo = {
        input: result.usage.input_tokens,
        output: result.usage.output_tokens,
        total: result.usage.input_tokens + result.usage.output_tokens
      };

      // Never log base64 image payloads: record only their count.
      langfuse.generation({
        input: { state, questions, imageCount },
        output: result.answers,
        traceId: options.trace?.id,
        name: opName,
        model,
        startTime: new Date(Date.now() - durationMs),
        endTime: new Date(),
        usage: usageInfo,
        metadata: {
          operationType: this.getOperationType(opName),
          durationMs: Math.round(durationMs),
          decisionModel: true,
          responseModel: result.model
        }
      });

      return result;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const failureDurationMs = performance.now() - start;

      langfuse.generation({
        input: { state, questions, imageCount },
        traceId: options.trace?.id,
        name: opName,
        model,
        startTime: new Date(Date.now() - failureDurationMs),
        endTime: new Date(),
        ...(usageInfo ? { usage: usageInfo } : {}),
        level: 'ERROR',
        statusMessage: errorMessage,
        metadata: {
          operationType: this.getOperationType(opName),
          durationMs: Math.round(failureDurationMs),
          decisionModel: true
        }
      });

      if (error instanceof OllamaError) throw error;
      throw new OllamaError(`Ollama Problem. ${errorMessage}`);
    } finally {
      if (connectionId !== undefined) {
        this.connectionPool.releaseConnection(connectionId);
      }
    }
  }

  async verifyOllama(): Promise<boolean> {
    try {
      const isCloud = config.ollama.cloudEnabled;
      const apiUrl = isCloud ? `${config.ollama.cloudUrl}/api/tags` : `${config.ollama.url}/api/tags`;

      const headers: Record<string, string> = {};
      if (isCloud && config.ollama.cloudApiKey) {
        headers['Authorization'] = `Bearer ${config.ollama.cloudApiKey}`;
      }

      logger.debug(`Verifying Ollama connection`, { isCloud, apiUrl, model: config.ollama.model });

      const response = await fetch(apiUrl, { headers });

      if (!response.ok) {
        logger.error(`Ollama API returned ${response.status}`, { apiUrl, isCloud });
        return false;
      }

      const data: any = await response.json();
      const models = data.models || [];

      logger.debug(`Available models:`, { count: models.length, models: models.map((m: any) => m.name) });

      // Try exact match first, then partial match
      const modelExists = models.some((m: any) => {
        const modelName = m.name || m.model;
        return modelName === config.ollama.model || modelName.includes(config.ollama.model);
      });

      if (!modelExists) {
        logger.warn(`Model ${config.ollama.model} not found in available models`, {
          availableModels: models.map((m: any) => m.name || m.model),
          requestedModel: config.ollama.model
        });
      }

      return modelExists;
    } catch (error) {
      logger.error('Ollama verification failed', {
        error: error instanceof Error ? error.message : String(error),
        isCloud: config.ollama.cloudEnabled,
        url: config.ollama.cloudEnabled ? config.ollama.cloudUrl : config.ollama.url
      });
      return false;
    }
  }

  async verifyCloudConfiguration(): Promise<boolean> {
    if (!config.ollama.cloudEnabled) {
      return true; // Cloud not enabled, no need to verify
    }

    if (!config.ollama.cloudApiKey) {
      logger.warn('Ollama Cloud is enabled but API key is missing');
      return false;
    }

    if (!config.ollama.cloudUrl) {
      logger.warn('Ollama Cloud is enabled but URL is missing');
      return false;
    }

    try {
      const response = await fetch(`${config.ollama.cloudUrl}/api/tags`, {
        headers: { 'Authorization': `Bearer ${config.ollama.cloudApiKey}` }
      });
      return response.ok;
    } catch (error) {
      logger.error('Ollama Cloud configuration verification failed', { error });
      return false;
    }
  }

  /**
   * Verifies that an image depicts the requested car and carries no overlaid
   * text, using a local multimodal decision model (Clef Flash by default).
   * The two yes/no probabilities are compared with the configured vision
   * thresholds (`VISION_MODEL_CONFIDENCE_THRESHOLD` /
   * `VISION_TEXT_CONFIDENCE_THRESHOLD`).
   */
  async verifyImageContainsCar(carInfo: string, year: string | number, imageUrl: string, trace: any): Promise<boolean> {
    const span = trace.span ? trace.span({
      name: "verify_image_vision",
      metadata: { carInfo, year, imageUrl }
    }) : { end: () => { } };

    try {
      const response = await fetch(imageUrl);
      if (!response.ok) throw new Error('Failed to fetch image for vision verification', { cause: new Error(`Status: ${response.status}`) });

      const buffer = await response.arrayBuffer();
      const base64Image = Buffer.from(buffer).toString('base64');

      const questions: Record<string, DecisionQuestion> = {
        car_match: {
          type: 'noul',
          instructions: `The attached image is a candidate photo for a ${carInfo} (${year}). Does the image clearly show a vehicle of this make and model (same model year or generation)?`,
          criteria: {
            true: `The image clearly shows a ${carInfo} (${year})`,
            false: 'The image shows a different make or model, no car, or is too unclear to identify it as the requested car'
          }
        },
        overlay_text: {
          type: 'noul',
          instructions: 'Does the image contain overlaid text, a watermark, a caption, or UI elements (excluding the car brand logo)?',
          criteria: {
            true: 'There is overlaid text, a watermark, a caption or UI elements in the image',
            false: 'Clean photo with no overlaid text, watermark or UI elements'
          }
        }
      };

      const result = await this.callOllamaDecision(
        `Verify whether this image is a clean photo of a ${carInfo} (${year}).`,
        questions,
        {
          model: config.ollama.decisionModels.vision,
          images: [base64Image],
          trace,
          operationName: 'vision_verification'
        }
      );

      const carMatch = result.answers.car_match;
      const overlayText = result.answers.overlay_text;
      if (carMatch?.type !== 'noul' || overlayText?.type !== 'noul') {
        throw new OllamaError('Vision decision response is missing the expected noul answers');
      }

      const modelConfidence = carMatch.noul;
      const textConfidence = overlayText.noul;
      const isValid = (modelConfidence > config.vision.modelConfidenceThreshold) && (textConfidence < config.vision.textConfidenceThreshold);

      if (span.end) span.end({ output: { modelConfidence, textConfidence, isValid } });
      return isValid;
    } catch (error) {
      logger.warn('Vision verification failed, rejecting image', { error: String(error) });
      if (span.end) span.end({ level: "WARNING", statusMessage: String(error) });
      return false;
    }
  }

  /**
   * Preloads the chat model and the judge decision model so the first search
   * does not pay the model-load time (tens of seconds on local disks). An
   * empty-message chat call loads the model without generating; the judge is
   * loaded with a minimal yes/no question. Failures are logged, never thrown.
   */
  async warmUpModels(): Promise<void> {
    const isCloud = config.ollama.cloudEnabled;
    const baseUrl = isCloud ? config.ollama.cloudUrl : config.ollama.url;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (isCloud && config.ollama.cloudApiKey) {
      headers['Authorization'] = `Bearer ${config.ollama.cloudApiKey}`;
    }

    try {
      const chatResponse = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: config.ollama.model,
          messages: [],
          stream: false,
          keep_alive: config.ollama.keepAlive
        })
      });
      if (!chatResponse.ok) {
        logger.warn('Ollama chat model warm-up failed', {
          status: chatResponse.status,
          model: config.ollama.model
        });
      }
    } catch (error) {
      logger.warn('Ollama chat model warm-up failed', {
        error: error instanceof Error ? error.message : String(error),
        model: config.ollama.model
      });
    }

    const judgeModel = config.ollama.decisionModels.judge;
    if (!judgeModel || judgeModel === config.ollama.model) return;

    try {
      const judgeResponse = await fetch(`${baseUrl}/v1/systemone`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: judgeModel,
          state: 'Warm-up request. Is the model loaded and ready?',
          questions: {
            ready: { type: 'noul', instructions: 'Is the model ready to answer questions?' }
          },
          keep_alive: config.ollama.keepAlive
        })
      });
      if (!judgeResponse.ok) {
        logger.warn('Ollama judge model warm-up failed', {
          status: judgeResponse.status,
          model: judgeModel
        });
      }
    } catch (error) {
      logger.warn('Ollama judge model warm-up failed', {
        error: error instanceof Error ? error.message : String(error),
        model: judgeModel
      });
    }
  }

  closeConnections(): void {
    this.connectionPool.closeAll();
  }
}