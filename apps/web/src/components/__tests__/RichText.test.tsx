import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { Provider } from '../ui/provider.js';
import RichText from '../RichText.js';

describe('RichText', () => {
  afterEach(() => cleanup());

  it('renders plain text unchanged', () => {
    render(
      <Provider>
        <RichText text="Plain analysis text" />
      </Provider>
    );
    expect(screen.getByText('Plain analysis text')).toBeInTheDocument();
  });

  it('renders double-asterisk markers as strong elements', () => {
    const { container } = render(
      <Provider>
        <RichText text="This is **very important** and **safe** text" />
      </Provider>
    );

    const strongs = container.querySelectorAll('strong');
    expect(strongs).toHaveLength(2);
    expect(strongs[0]).toHaveTextContent('very important');
    expect(strongs[1]).toHaveTextContent('safe');
    const paragraph = container.querySelector('p');
    expect(paragraph?.textContent).toBe('This is very important and safe text');
    expect(paragraph?.textContent).not.toContain('**');
  });

  it('keeps literal asterisks when markers are unmatched', () => {
    const { container } = render(
      <Provider>
        <RichText text="Price is **unknown" />
      </Provider>
    );
    expect(container.querySelectorAll('strong')).toHaveLength(0);
    expect(container.querySelector('p')?.textContent).toBe('Price is **unknown');
  });

  it('renders line breaks between lines', () => {
    const { container } = render(
      <Provider>
        <RichText text={'First **bold** line\nSecond line'} />
      </Provider>
    );
    expect(container.querySelectorAll('br')).toHaveLength(1);
    expect(container.querySelector('strong')).toHaveTextContent('bold');
    const paragraph = container.querySelector('p');
    expect(paragraph?.textContent).toContain('Second line');
  });
});
