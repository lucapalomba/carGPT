import { Box, Flex, Text, useBreakpointValue } from '@chakra-ui/react';
import type { Car } from '@cargpt/shared';
import ImageCarousel from './ImageCarousel';
import RichText from './RichText';
import { PinButton, ProviderLinks, ScoreBadge } from './CarCardParts';
import { formatCarName, formatCarSubtitle, getDisplayPrice } from '../utils/carDisplay';

interface RefinedCarCardProps {
  car: Car;
  index: number;
  pinned: boolean;
  onTogglePin: (index: number) => void;
}

function RefinedCarCard({ car, index, pinned, onTogglePin }: RefinedCarCardProps) {
  const carName = formatCarName(car);
  const subtitle = formatCarSubtitle(car);
  const price = getDisplayPrice(car);
  const priceLabel =
    useBreakpointValue({ base: 'Estimated price', lg: 'Price' }) ?? 'Price';

  return (
    <Box
      as="article"
      data-testid="car-card"
      h="full"
      bg="surfaceBright"
      borderWidth="1px"
      borderColor={pinned ? 'tertiary' : 'outlineVariant'}
      rounded="lg"
      p={4}
      shadow="sm"
      display="flex"
      flexDirection="column"
      gap={3}
    >
      <Flex align="flex-start" justify="space-between" gap={2}>
        <Box minW={0}>
          <ScoreBadge percentage={car.percentage} />
          <Text
            as="h3"
            mt={1}
            fontFamily="heading"
            fontSize="16px"
            lineHeight="22px"
            fontWeight={600}
            color="onSurface"
            data-testid="car-name"
          >
            {carName}
          </Text>
          {subtitle ? (
            <Text
              fontFamily="body"
              fontSize="12px"
              lineHeight="16px"
              letterSpacing="0.2px"
              fontWeight={600}
              color="onSurfaceVariant"
            >
              {subtitle}
            </Text>
          ) : null}
        </Box>
        <PinButton
          carIndex={index}
          carName={carName}
          pinned={pinned}
          onTogglePin={onTogglePin}
        />
      </Flex>

      <ImageCarousel images={car.images ?? []} height={{ base: '40', lg: '36' }} />

      <Flex align="baseline" justify="space-between" gap={2}>
        <Text
          fontFamily="body"
          fontSize="12px"
          lineHeight="16px"
          letterSpacing="0.2px"
          fontWeight={600}
          color="onSurfaceVariant"
        >
          {priceLabel}
        </Text>
        <Text
          fontFamily="mono"
          fontSize="14px"
          lineHeight="20px"
          fontWeight={500}
          color={price.unknown ? 'error' : 'primary'}
          fontVariantNumeric="tabular-nums"
          textAlign="right"
        >
          {price.text}
        </Text>
      </Flex>

      {car.reason ? (
        <RichText
          fontFamily="body"
          fontSize="15px"
          lineHeight="22px"
          color="onSurfaceVariant"
          text={car.reason}
        />
      ) : null}

      {car.search_links && car.search_links.length > 0 ? (
        <Box mt="auto" pt={3} borderTopWidth="1px" borderTopColor="outlineVariant">
          <ProviderLinks links={car.search_links} variant="compact" />
        </Box>
      ) : null}
    </Box>
  );
}

export default RefinedCarCard;
