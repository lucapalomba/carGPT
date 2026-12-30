import { Box, Flex, Text } from '@chakra-ui/react';
import { LuCircleCheck, LuInfo } from 'react-icons/lu';
import type { Car } from '@cargpt/shared';
import ImageCarousel from './ImageCarousel';
import RichText from './RichText';
import { PinButton, ProviderLinks, ScoreBadge } from './CarCardParts';
import {
  formatCarName,
  formatCarSubtitle,
  getCarStats,
  getDisplayPrice,
} from '../utils/carDisplay';

interface CarCardProps {
  car: Car;
  index: number;
  pinned: boolean;
  onTogglePin: (index: number) => void;
}

function CarCard({ car, index, pinned, onTogglePin }: CarCardProps) {
  const carName = formatCarName(car);
  const subtitle = formatCarSubtitle(car);
  const price = getDisplayPrice(car);
  const stats = getCarStats(car);
  const strengths = car.strengths ?? [];
  const weaknesses = car.weaknesses ?? [];

  return (
    <Box
      as="article"
      data-testid="car-card"
      h="full"
      bg="surfaceBright"
      borderWidth="1px"
      borderColor={pinned ? 'tertiary' : 'outlineVariant'}
      rounded="lg"
      p={{ base: 4, lg: 6 }}
      shadow="sm"
      display="flex"
      flexDirection="column"
      gap={4}
    >
      <Flex align="flex-start" justify="space-between" gap={2}>
        <Box minW={0}>
          <Flex align="center" gap={1}>
            <ScoreBadge percentage={car.percentage} />
            {car.type ? (
              <Text
                as="span"
                fontFamily="body"
                fontSize="12px"
                lineHeight="16px"
                letterSpacing="0.2px"
                fontWeight={600}
                color="onSurfaceVariant"
              >
                {car.type}
              </Text>
            ) : null}
          </Flex>
          <Text
            as="h3"
            mt={1}
            fontFamily="heading"
            fontSize="20px"
            lineHeight="26px"
            fontWeight={600}
            color="onSurface"
            data-testid="car-name"
          >
            {carName}
          </Text>
          {subtitle ? (
            <Text fontFamily="body" fontSize="15px" lineHeight="22px" color="onSurfaceVariant">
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

      <ImageCarousel images={car.images ?? []} />

      <Flex
        display={{ base: 'none', lg: 'flex' }}
        align="baseline"
        justify="space-between"
        gap={2}
      >
        <Text
          fontFamily="body"
          fontSize="13px"
          lineHeight="18px"
          letterSpacing="0.15px"
          fontWeight={600}
          color="onSurfaceVariant"
        >
          Estimated price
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

      <Box
        display={{ base: 'grid', lg: 'none' }}
        gridTemplateColumns="repeat(3, minmax(0, 1fr))"
        gap={1}
        rounded="md"
        bg="surfaceLow"
        p={3}
      >
        <Box display="flex" flexDirection="column">
          <Text
            fontFamily="body"
            fontSize="12px"
            lineHeight="16px"
            letterSpacing="0.2px"
            fontWeight={600}
            color="onSurfaceVariant"
          >
            Price
          </Text>
          <Text
            fontFamily="mono"
            fontSize="14px"
            lineHeight="20px"
            fontWeight={500}
            color={price.unknown ? 'error' : 'primary'}
            fontVariantNumeric="tabular-nums"
          >
            {stats.price}
          </Text>
        </Box>
        <Box display="flex" flexDirection="column">
          <Text
            fontFamily="body"
            fontSize="12px"
            lineHeight="16px"
            letterSpacing="0.2px"
            fontWeight={600}
            color="onSurfaceVariant"
          >
            Boot
          </Text>
          <Text
            fontFamily="mono"
            fontSize="14px"
            lineHeight="20px"
            fontWeight={500}
            color="onSurface"
            fontVariantNumeric="tabular-nums"
          >
            {stats.trunkVolume}
          </Text>
        </Box>
        <Box display="flex" flexDirection="column">
          <Text
            fontFamily="body"
            fontSize="12px"
            lineHeight="16px"
            letterSpacing="0.2px"
            fontWeight={600}
            color="onSurfaceVariant"
          >
            Consumption
          </Text>
          <Text
            fontFamily="mono"
            fontSize="14px"
            lineHeight="20px"
            fontWeight={500}
            color="onSurface"
            fontVariantNumeric="tabular-nums"
          >
            {stats.consumption}
          </Text>
        </Box>
      </Box>

      {car.reason ? (
        <RichText
          fontFamily="body"
          fontSize="15px"
          lineHeight="22px"
          color="onSurface"
          text={car.reason}
        />
      ) : null}

      {price.unknown ? (
        <Text
          display={{ base: 'block', lg: 'none' }}
          fontFamily="body"
          fontSize="12px"
          lineHeight="16px"
          fontWeight={600}
          color="error"
        >
          {price.text}
        </Text>
      ) : null}

      <Box
        display="flex"
        flexDirection="column"
        gap={4}
      >
        {strengths.length > 0 ? (
          <Box display="flex" flexDirection="column" gap={1}>
            <Text
              fontFamily="body"
              fontSize="13px"
              lineHeight="18px"
              letterSpacing="0.15px"
              fontWeight={600}
              color="onSurface"
            >
              Strengths
            </Text>
            <Box
              as="ul"
              listStyleType="none"
              p={0}
              m={0}
              display="flex"
              flexDirection="column"
              gap={1.5}
            >
              {strengths.map((strength, idx) => (
                <Flex as="li" key={idx} align="flex-start" gap={2}>
                  <Box as="span" color="success" mt="2px" flexShrink={0} display="inline-flex">
                    <LuCircleCheck size={16} aria-hidden="true" />
                  </Box>
                  <RichText
                    fontFamily="body"
                    fontSize="15px"
                    lineHeight="22px"
                    color="onSurfaceVariant"
                    text={strength}
                  />
                </Flex>
              ))}
            </Box>
          </Box>
        ) : null}

        {weaknesses.length > 0 ? (
          <Box display="flex" flexDirection="column" gap={1}>
            <Text
              fontFamily="body"
              fontSize="13px"
              lineHeight="18px"
              letterSpacing="0.15px"
              fontWeight={600}
              color="onSurface"
            >
              Weaknesses
            </Text>
            <Box
              as="ul"
              listStyleType="none"
              p={0}
              m={0}
              display="flex"
              flexDirection="column"
              gap={1.5}
            >
              {weaknesses.map((weakness, idx) => (
                <Flex as="li" key={idx} align="flex-start" gap={2}>
                  <Box as="span" color="accent" mt="2px" flexShrink={0} display="inline-flex">
                    <LuInfo size={16} aria-hidden="true" />
                  </Box>
                  <RichText
                    fontFamily="body"
                    fontSize="15px"
                    lineHeight="22px"
                    color="onSurfaceVariant"
                    text={weakness}
                  />
                </Flex>
              ))}
            </Box>
          </Box>
        ) : null}
      </Box>

      {car.search_links && car.search_links.length > 0 ? (
        <Box mt="auto" pt={4} borderTopWidth="1px" borderTopColor="outlineVariant">
          <ProviderLinks links={car.search_links} variant="full" />
        </Box>
      ) : null}
    </Box>
  );
}

export default CarCard;
