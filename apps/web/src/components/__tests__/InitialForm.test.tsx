import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from '../ui/provider.js';
import InitialForm from '../InitialForm.js';

const renderForm = (props: { onSearch?: (value: string) => void; initialRequirements?: string } = {}) =>
  render(
    <Provider>
      <InitialForm
        onSearch={props.onSearch ?? vi.fn()}
        isSearching={false}
        initialRequirements={props.initialRequirements}
      />
    </Provider>
  );

describe('InitialForm', () => {
  afterEach(() => cleanup());

  it('fills the textarea from a scenario card and clears selection on typing', async () => {
    const user = userEvent.setup();
    renderForm();

    const scenario = screen.getByRole('button', { name: /Reliable family car/i });
    await user.click(scenario);

    const textarea = screen.getByRole('textbox', { name: /Describe your requirements/i });
    expect((textarea as HTMLTextAreaElement).value).toContain(
      'Looking for a reliable family car with:'
    );
    expect(scenario).toHaveAttribute('aria-pressed', 'true');
    expect(textarea).toHaveFocus();

    await user.type(textarea, ' extra');
    expect(scenario).toHaveAttribute('aria-pressed', 'false');
  });

  it('validates short input inline, clears the error when typing and submits valid input', async () => {
    const user = userEvent.setup();
    const onSearch = vi.fn();
    renderForm({ onSearch });

    const textarea = screen.getByRole('textbox', { name: /Describe your requirements/i });
    await user.type(textarea, 'short');
    fireEvent.submit(textarea.closest('form')!);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Please describe your requirements in more detail (at least 10 characters)'
    );
    expect(onSearch).not.toHaveBeenCalled();

    await user.type(textarea, ' but now long enough');
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.submit(textarea.closest('form')!);
    expect(onSearch).toHaveBeenCalledWith('short but now long enough');
  });

  it('prefills the textarea with initialRequirements', () => {
    renderForm({ initialRequirements: 'Previous query text' });
    expect(screen.getByRole('textbox', { name: /Describe your requirements/i })).toHaveValue(
      'Previous query text'
    );
  });

  it('throws when a compound part is rendered outside the root', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <Provider>
          <InitialForm.PromptCard />
        </Provider>
      )
    ).toThrow(/must be used within an InitialForm.Root/);
    errorSpy.mockRestore();
  });

  it('uses desktop copy and prompts on large viewports', async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => {
      const match = query.match(/min-width:\s*([\d.]+)(em|px)/);
      const px = match
        ? match[2] === 'em'
          ? parseFloat(match[1]) * 16
          : parseFloat(match[1])
        : 0;
      return {
        matches: px <= 1280,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      } as MediaQueryList;
    }) as typeof window.matchMedia;

    try {
      renderForm();
      expect(
        await screen.findByRole('heading', {
          name: "Describe the car you're looking for, the agent handles the rest.",
        })
      ).toBeInTheDocument();
      expect(screen.getByText('Or try a scenario')).toBeInTheDocument();
      expect(screen.getByText('Click to fill')).toBeInTheDocument();
      expect(
        screen.getByText('The more detail you add, the more accurate the suggested models will be.')
      ).toBeInTheDocument();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});
