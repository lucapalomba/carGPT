import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PromptService } from '../promptService.js';
import { readFileSync } from 'fs';
import path from 'path';
import logger from '../../utils/logger.js';
import { resolveServerPath } from '../../utils/assetPaths.js';

vi.mock('fs');
vi.mock('../../utils/logger.js');

describe('PromptService', () => {
  let promptService: PromptService;

  beforeEach(() => {
    vi.clearAllMocks();
    promptService = new PromptService();
  });

  it('should load a template successfully', () => {
    const mockContent = 'mock template content';
    vi.mocked(readFileSync).mockReturnValue(mockContent);

    const result = promptService.loadTemplate('test.md');

    expect(result).toBe(mockContent);
    expect(readFileSync).toHaveBeenCalledWith(
      resolveServerPath('prompt-templates', 'test.md'),
      'utf8'
    );
    expect(path.isAbsolute(vi.mocked(readFileSync).mock.calls[0][0] as string)).toBe(true);
  });

  it('should throw an error and log if template loading fails', () => {
    vi.mocked(readFileSync).mockImplementation(() => {
      throw new Error('File not found');
    });

    expect(() => promptService.loadTemplate('missing.md')).toThrow('Unable to load prompt template: missing.md');
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('Error loading template missing.md:'),
      expect.any(Object)
    );
  });
});
