import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { Provider } from '../ui/provider.js';
import AppHeader from '../AppHeader.js';

describe('AppHeader', () => {
  afterEach(() => cleanup());

  it('renders the brand, round logo, subtitle and action slot', () => {
    const { container } = render(
      <Provider>
        <AppHeader subtitle="Your ideal cars">
          <button type="button">New search</button>
        </AppHeader>
      </Provider>
    );

    expect(screen.getByText('CarGPT')).toBeInTheDocument();
    expect(screen.getByText('Your ideal cars')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New search' })).toBeInTheDocument();
    expect(container.querySelector('img')).toHaveAttribute('src', '/cargpt_mark.png');
  });

  it('renders without subtitle and without children', () => {
    render(
      <Provider>
        <AppHeader />
      </Provider>
    );

    expect(screen.getByText('CarGPT')).toBeInTheDocument();
    expect(screen.queryByText('Your ideal cars')).toBeNull();
  });
});
