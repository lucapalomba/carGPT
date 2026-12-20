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
  CarSuggestionsSchema,
  ElaborationSchema,
  JudgeVerdictSchema,
  SearchIntentSchema,
  DecisionQuestion,
  SystemOneResponse,
  SystemOneResponseSchema
} from '../utils/schemas.js';

export interface Message {
  role: string;
  content: string;
  images?: string[];
}

/**
 * Connection pool for Ollama API requests
 */
class OllamaConnectionPool {
  private connections: Map<string, AbortController> = new Map();
  private maxConnections: number = 5;
  private activeConnections: number = 0;

  async getConnection(operationName: string): Promise<AbortController> {
    if (this.activeConnections >= this.maxConnections) {
      // logger implementation would go here
      await this.waitForConnection();
    }

    const controller = new AbortController();
    this.connections.set(operationName, controller);
    this.activeConnections++;

    return controller;
  }

  releaseConnection(operationName: string): void {
    this.connections.delete(operationName);
    this.activeConnections--;
  }

  private async waitForConnection(): Promise<void> {
    return new Promise(resolve => {
      const checkConnection = () => {
        if (this.activeConnections < this.maxConnections) {
          resolve();
        } else {
          setTimeout(checkConnection, 100);
        }
      };
      checkConnection();
    });
  }

  closeAll(): void {
    this.connections.forEach(controller => controller.abort());
    this.connections.clear();
    this.activeConnections = 0;
  }
}

@injectable()
export class OllamaService implements IOllamaService {
  private connectionPool = new OllamaConnectionPool();

  private getModelForOperation(operationName?: string): string {
    if (operationName?.includes('vision') || operationName?.includes('image')) {
      return config.ollama.models.vision;
    }

    // For cloud, you might want to use different models
    // This allows future customization for cloud-specific models
    return config.ollama.model;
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

  private isCloudModel(modelName?: string): boolean {
    // Logic to determine if a model is cloud-specific
    // This can be extended with pattern matching or explicit lists
    const cloudPrefixes = ['cloud:', 'remote:', 'api:'];
    return cloudPrefixes.some(prefix => modelName?.startsWith(prefix)) || config.ollama.cloudEnabled;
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

    try {
      logger.debug(`Calling Ollama API with structured output (${opName})`, { model, messageCount: messages.length, isCloud });
      const controller = await this.connectionPool.getConnection(opName);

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
      this.connectionPool.releaseConnection(opName);
    }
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

    try {
      logger.debug(`Calling Ollama decision API (${opName})`, {
        model,
        questionCount: Object.keys(questions).length,
        imageCount,
        isCloud
      });

      const controller = await this.connectionPool.getConnection(opName);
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
      this.connectionPool.releaseConnection(opName);
    }
  }

  /**
   * Convenience method for intent analysis with structured output
   */
  async analyzeIntent(
    query: string,
    trace?: any,
    modelOverride?: string
  ): Promise<any> {
    const messages: Message[] = [{
      role: 'user',
      content: `Analyze the user intent: ${query}`
    }];

    return this.callOllamaStructured(
      messages,
      SearchIntentSchema,
      trace,
      'intent_analysis',
      modelOverride
    );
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

  /**
   * Generate suggestions with structured output
   */
  async generateSuggestions(
    context: string,
    trace?: any,
    modelOverride?: string
  ): Promise<any> {
    const messages: Message[] = [{
      role: 'user',
      content: `Generate suggestions based on: ${context}`
    }];

    return this.callOllamaStructured(
      messages,
      CarSuggestionsSchema,
      trace,
      'suggestion_generation',
      modelOverride
    );
  }

  /**
   * Elaborate content with structured output
   */
  async elaborateContent(
    summary: string,
    context: string,
    trace?: any,
    modelOverride?: string
  ): Promise<any> {
    const messages: Message[] = [{
      role: 'user',
      content: `Elaborate on this content with context: ${summary}. Context: ${context}`
    }];

    return this.callOllamaStructured(
      messages,
      ElaborationSchema,
      trace,
      'content_elaboration',
      modelOverride
    );
  }

  /**
   * Evaluate decision with structured output
   */
  async evaluateDecision(
    options: any,
    criteria: any,
    trace?: any,
    modelOverride?: string
  ): Promise<any> {
    const messages: Message[] = [{
      role: 'user',
      content: `Evaluate this decision. Options: ${JSON.stringify(options)}. Criteria: ${JSON.stringify(criteria)}`
    }];

    return this.callOllamaStructured(
      messages,
      JudgeVerdictSchema,
      trace,
      'decision_evaluation',
      modelOverride
    );
  }
}