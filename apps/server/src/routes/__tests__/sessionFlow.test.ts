import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { container } from '../../container/index.js';
import { SERVICE_IDENTIFIERS } from '../../container/interfaces.js';
import type { IAIService, IConversationService } from '../../container/interfaces.js';
import { ConversationService } from '../../services/conversationService.js';
import { sessionIdMiddleware } from '../../middleware/session.js';
import { notFoundHandler, errorHandler } from '../../middleware/errorHandler.js';
import apiRoutes from '../api.js';

/**
 * Integration path through the real routes, session middleware, controllers and
 * conversation store (issue #251). Only the AI service is stubbed, so the
 * find -> refine -> reset conversation flow with a stable session id is
 * exercised end to end over HTTP.
 */
describe('conversation session flow (issue #251)', () => {
  let app: express.Application;
  let conversationService: ConversationService;
  let fakeAI: IAIService & {
    findCarsWithImages: ReturnType<typeof vi.fn>;
    refineCarsWithImages: ReturnType<typeof vi.fn>;
  };

  beforeAll(() => {
    conversationService = new ConversationService();
    fakeAI = {
      findCarsWithImages: vi.fn(async () => ({
        analysis: 'initial analysis',
        cars: [{ make: 'Fiat', model: 'Panda', year: 2020, price: '10000' }]
      })),
      refineCarsWithImages: vi.fn(async () => ({
        analysis: 'refined analysis',
        cars: [{ make: 'Fiat', model: '500', year: 2021, price: '12000' }]
      })),
      verify: vi.fn(async () => true)
    } as unknown as typeof fakeAI;

    container.unbindAll();
    container.bind<IAIService>(SERVICE_IDENTIFIERS.AI_SERVICE).toConstantValue(fakeAI);
    container.bind<IConversationService>(SERVICE_IDENTIFIERS.CONVERSATION_SERVICE).toConstantValue(conversationService);

    app = express();
    app.use(sessionIdMiddleware);
    app.use(express.json());
    app.use('/api', apiRoutes);
    app.use(notFoundHandler);
    app.use(errorHandler);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    conversationService.stopCleanup();
  });

  afterAll(() => {
    conversationService.stopCleanup();
    container.unbindAll();
  });

  it('keeps the conversation across find -> refine -> reset with a stable X-Session-Id', async () => {
    const sessionId = 'integration-session-1';

    const find = await request(app)
      .post('/api/find-cars')
      .set('X-Session-Id', sessionId)
      .send({ requirements: 'I need a compact city car under 15000 EUR' });

    expect(find.status).toBe(200);
    expect(find.body.success).toBe(true);
    expect(find.body.conversationId).toBe(sessionId);
    expect(find.headers['x-session-id']).toBe(sessionId);
    expect(fakeAI.findCarsWithImages).toHaveBeenCalledWith(expect.any(String), expect.any(String), sessionId);

    const refine = await request(app)
      .post('/api/refine-search')
      .set('X-Session-Id', sessionId)
      .send({ feedback: 'Make it cheaper', pinnedCars: [] });

    expect(refine.status).toBe(200);
    expect(refine.body.analysis).toBe('refined analysis');
    expect(fakeAI.refineCarsWithImages).toHaveBeenCalledWith(
      'Make it cheaper',
      expect.any(String),
      sessionId,
      expect.stringContaining('I need a compact city car under 15000 EUR'),
      []
    );

    const reset = await request(app)
      .post('/api/reset-conversation')
      .set('X-Session-Id', sessionId)
      .send({});

    expect(reset.status).toBe(200);

    const refineAfterReset = await request(app)
      .post('/api/refine-search')
      .set('X-Session-Id', sessionId)
      .send({ feedback: 'Again' });

    expect(refineAfterReset.status).toBe(400);
    expect(refineAfterReset.body.message).toMatch(/No active conversation found/);
  });

  it('generates and echoes a session id when the client sends none, and accepts it on refine', async () => {
    const find = await request(app)
      .post('/api/find-cars')
      .send({ requirements: 'I need a reliable family car with good safety' });

    expect(find.status).toBe(200);
    const generatedId = find.headers['x-session-id'];
    expect(generatedId).toBeTruthy();
    expect(find.body.conversationId).toBe(generatedId);

    const refine = await request(app)
      .post('/api/refine-search')
      .set('X-Session-Id', generatedId)
      .send({ feedback: 'More space' });

    expect(refine.status).toBe(200);
    expect(fakeAI.refineCarsWithImages).toHaveBeenCalledWith(
      'More space',
      expect.any(String),
      generatedId,
      expect.any(String),
      []
    );
  });
});
