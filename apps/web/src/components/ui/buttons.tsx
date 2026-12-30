import { Button, type ButtonProps } from '@chakra-ui/react';

export type PillButtonTone = 'primary' | 'secondary' | 'destructive' | 'link';

interface PillButtonProps extends ButtonProps {
  tone?: PillButtonTone;
}

const TONE_STYLES: Record<PillButtonTone, ButtonProps> = {
  primary: {
    bg: 'primary',
    color: 'onPrimary',
    shadow: 'sm',
    _hover: { bg: 'primaryContainer' },
  },
  secondary: {
    bg: 'surfaceBright',
    color: 'onSurface',
    borderWidth: '1px',
    borderColor: 'outlineVariant',
    _hover: { bg: 'surfaceLow' },
  },
  destructive: {
    bg: 'error',
    color: 'white',
    shadow: 'sm',
    _hover: { opacity: 0.9 },
  },
  link: {
    bg: 'surfaceLow',
    color: 'primary',
    _hover: { bg: 'secondaryContainer' },
  },
};

export function PillButton({ tone = 'primary', children, ...props }: PillButtonProps) {
  return (
    <Button
      variant="plain"
      rounded="full"
      fontFamily="body"
      fontSize="15px"
      lineHeight="20px"
      letterSpacing="0.1px"
      fontWeight={600}
      transition="background-color 120ms ease-out, transform 120ms ease-out"
      _active={{ transform: 'scale(0.98)' }}
      _focusVisible={{ outline: '2px solid', outlineColor: 'primary', outlineOffset: '2px' }}
      _disabled={{ opacity: 0.6, cursor: 'not-allowed' }}
      {...TONE_STYLES[tone]}
      {...props}
    >
      {children}
    </Button>
  );
}
