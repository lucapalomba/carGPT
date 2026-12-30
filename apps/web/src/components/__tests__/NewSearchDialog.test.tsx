import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { Provider } from '../ui/provider.js';
import NewSearchDialog from '../NewSearchDialog.js';

const renderDialog = (props: {
  open?: boolean;
  pinnedCars?: Array<{ make: string; model: string }>;
  onOpenChange?: (open: boolean) => void;
  onConfirm?: () => void;
} = {}) =>
  render(
    <Provider>
      <NewSearchDialog
        open={props.open ?? true}
        pinnedCars={props.pinnedCars ?? []}
        onOpenChange={props.onOpenChange ?? vi.fn()}
        onConfirm={props.onConfirm ?? vi.fn()}
      />
    </Provider>
  );

describe('NewSearchDialog', () => {
  afterEach(() => cleanup());

  it('renders the confirmation copy and handles cancel/confirm', () => {
    const onOpenChange = vi.fn();
    const onConfirm = vi.fn();
    renderDialog({ onOpenChange, onConfirm });

    expect(screen.getByText('Start a new search?')).toBeInTheDocument();
    expect(
      screen.getByText(
        'You will lose the current results and your refinements. This action cannot be undone.'
      )
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByRole('button', { name: 'Yes, start over' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('lists pinned car names in the warning message', () => {
    renderDialog({
      pinnedCars: [
        { make: 'Toyota', model: 'RAV4' },
        { make: 'Kia', model: 'Niro' },
      ],
    });

    expect(
      screen.getByText(
        'You will lose the current results, your refinements and the pinned cars (Toyota RAV4, Kia Niro). This action cannot be undone.'
      )
    ).toBeInTheDocument();
  });

  it('renders nothing when closed', () => {
    renderDialog({ open: false });
    expect(screen.queryByText('Start a new search?')).toBeNull();
  });
});
