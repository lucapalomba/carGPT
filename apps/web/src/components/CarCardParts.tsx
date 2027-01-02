import { Box, Button } from '@chakra-ui/react';
import { LuExternalLink, LuPin } from 'react-icons/lu';
import type { Car, CarSearchLink } from '@cargpt/shared';
import { getScoreTone } from '../utils/carDisplay';
import { PillButton } from './ui/buttons';

const PROVIDER_LABELS: Record<CarSearchLink['provider'], string> = {
  autoscout24: 'View on AutoScout24',
  'automobile-it': 'View on automobile.it',
};

const SCORE_TONE_STYLES = {
  success: { bg: 'successContainer', color: 'onSuccessContainer' },
  tertiary: { bg: 'tertiaryContainer', color: 'onTertiaryContainer' },
  error: { bg: 'errorContainer', color: 'onErrorContainer' },
} as const;

interface ScoreBadgeProps {
  percentage?: number;
}

export function ScoreBadge({ percentage }: ScoreBadgeProps) {
  if (typeof percentage !== 'number') return null;
  const tone = getScoreTone(percentage);
  return (
    <Box
      as="span"
      display="inline-flex"
      alignItems="center"
      rounded="full"
      px="10px"
      py="2px"
      bg={SCORE_TONE_STYLES[tone].bg}
      color={SCORE_TONE_STYLES[tone].color}
      fontFamily="body"
      fontSize={{ base: '12px', lg: '13px' }}
      lineHeight={{ base: '16px', lg: '18px' }}
      fontWeight={600}
      letterSpacing="0.15px"
      fontVariantNumeric="tabular-nums"
    >
      {Math.round(percentage)}/100
    </Box>
  );
}

interface PinButtonProps {
  carIndex: number;
  carName: string;
  pinned: boolean;
  onTogglePin: (index: number) => void;
}

export function PinButton({
  carIndex,
  carName,
  pinned,
  onTogglePin,
}: PinButtonProps) {
  return (
    <Button
      type="button"
      variant="plain"
      aria-pressed={pinned}
      aria-label={pinned ? `Unpin car: ${carName}` : `Pin car: ${carName}`}
      onClick={() => onTogglePin(carIndex)}
      display="inline-flex"
      alignItems="center"
      gap={1}
      rounded="full"
      px={3}
      py={1}
      flexShrink={0}
      borderWidth="1px"
      borderColor={pinned ? 'tertiary' : 'outlineVariant'}
      bg={pinned ? 'tertiaryContainer' : 'surfaceBright'}
      color={pinned ? 'onTertiaryContainer' : 'onSurfaceVariant'}
      _hover={{ bg: pinned ? 'tertiaryContainer' : 'surfaceLow' }}
      _focusVisible={{ outline: '2px solid', outlineColor: 'primary', outlineOffset: '2px' }}
      fontFamily="body"
      fontSize="12px"
      lineHeight="16px"
      letterSpacing="0.2px"
      fontWeight={600}
      cursor="pointer"
      transition="background-color 120ms ease-out"
    >
      <LuPin
        size={15}
        fill={pinned ? 'currentColor' : 'none'}
        aria-hidden="true"
      />
      <Box as="span">{pinned ? 'Pinned' : 'Pin'}</Box>
    </Button>
  );
}

interface ProviderLinksProps {
  links?: Car['search_links'];
  variant: 'full' | 'compact';
}

export function ProviderLinks({ links, variant }: ProviderLinksProps) {
  if (!links || links.length === 0) return null;
  return (
    <Box
      display="grid"
      w="full"
      gap={1.5}
      gridTemplateColumns={
        variant === 'full'
          ? { base: 'repeat(2, minmax(0, 1fr))', lg: '1fr' }
          : '1fr'
      }
    >
      {links.map((link) => (
        <PillButton
          key={link.provider}
          asChild
          tone="link"
          px={variant === 'full' ? 4 : 3}
          py={variant === 'full' ? 2 : 1.5}
          fontSize={variant === 'full' ? '13px' : '12px'}
          display="inline-flex"
          alignItems="center"
          justifyContent="center"
          gap={1.5}
          data-testid={`provider-link-${link.provider}`}
        >
          <a href={link.url} target="_blank" rel="noopener noreferrer">
            <Box as="span">{PROVIDER_LABELS[link.provider]}</Box>
            <LuExternalLink size={14} aria-hidden="true" />
          </a>
        </PillButton>
      ))}
    </Box>
  );
}
