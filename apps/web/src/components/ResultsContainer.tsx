import { useEffect, useRef, useState } from 'react';
import { Box, Button, Flex, Input, Text, useBreakpointValue } from '@chakra-ui/react';
import { toast } from 'react-hot-toast';
import {
  LuChartBar,
  LuChevronDown,
  LuChevronUp,
  LuHistory,
  LuMessageSquare,
  LuSlidersHorizontal,
  LuX,
} from 'react-icons/lu';
import type { Car, SearchIntent } from '@cargpt/shared';
import CarCard from './CarCard';
import RefinedCarCard from './RefinedCarCard';
import ComparisonTable from './ComparisonTable';
import { PillButton } from './ui/buttons';
import RichText from './RichText';
import { formatRefinedSummary } from '../utils/carDisplay';

const EMPTY_CONSTRAINTS: string[] = [];
const EMPTY_DISMISSED: Set<string> = new Set();

interface ResultsContainerProps {
  cars: Car[];
  analysisHistory: string[];
  activeConstraints?: string[];
  searchIntent?: SearchIntent | null;
  pinnedIndices: Set<number>;
  onTogglePin: (index: number) => void;
  onRefine: (feedback: string) => void;
  isSearching: boolean;
}

function ResultsContainer({
  cars,
  analysisHistory,
  activeConstraints = EMPTY_CONSTRAINTS,
  searchIntent = null,
  pinnedIndices,
  onTogglePin,
  onRefine,
  isSearching,
}: ResultsContainerProps) {
  const [refineInput, setRefineInput] = useState('');
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const constraintContextKey = `${analysisHistory.length}|${activeConstraints.join('\u0001')}`;
  const [dismissedState, setDismissedState] = useState<{
    key: string;
    values: Set<string>;
  }>(() => ({ key: constraintContextKey, values: new Set() }));
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    resultsRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  const dismissedConstraints =
    dismissedState.key === constraintContextKey ? dismissedState.values : EMPTY_DISMISSED;
  const isRefined = analysisHistory.length > 1;
  const initialAnalysis = analysisHistory[0] ?? '';
  const latestAnalysis = analysisHistory[analysisHistory.length - 1] ?? '';
  const refinementNumber = Math.max(analysisHistory.length - 1, 0);
  const previousHistory = analysisHistory.slice(0, -1);
  const visibleConstraints = activeConstraints.filter(
    (constraint) => !dismissedConstraints.has(constraint)
  );
  const pinnedCount = pinnedIndices.size;

  const initialTitle =
    useBreakpointValue({
      base: 'Initial analysis',
      lg: 'Initial analysis by the agent',
    }) ?? 'Initial analysis';
  const initialBadge =
    useBreakpointValue({
      base: `${cars.length} models`,
      lg: `${cars.length} models found`,
    }) ?? '';
  const refinementTitle =
    useBreakpointValue({
      base: `Refinement #${refinementNumber}`,
      lg: `Refinement #${refinementNumber} · Last update`,
    }) ?? `Refinement #${refinementNumber}`;
  const pinnedBadge =
    useBreakpointValue({
      base: pinnedCount === 1 ? '1 pinned' : `${pinnedCount} pinned`,
      lg: pinnedCount === 1 ? '1 pinned car' : `${pinnedCount} pinned cars`,
    }) ?? '';
  const initialRefineLabel =
    useBreakpointValue({
      base: 'Refine results',
      lg: 'Refine these results',
    }) ?? 'Refine results';
  const refineLabel = isRefined ? 'Refine further' : initialRefineLabel;
  const refinePlaceholder =
    useBreakpointValue({
      base: isRefined
        ? "e.g. 'I prefer a hybrid engine'..."
        : "e.g. 'No SUVs', 'Under €28,000'...",
      lg: isRefined
        ? "e.g. 'I prefer a hybrid engine', 'Max 50,000 km'..."
        : "e.g. 'I'd prefer a station wagon not an SUV', 'Under €28,000', 'German cars only'...",
    }) ?? '';
  const sectionHeading =
    useBreakpointValue({
      base: isRefined ? `${cars.length} models updated` : 'Recommended models',
      lg: isRefined
        ? `Updated comparison (${cars.length} models)`
        : 'Quick comparison',
    }) ?? '';

  const handleRefine = (event: React.FormEvent) => {
    event.preventDefault();
    const feedback = refineInput.trim();
    if (!feedback) {
      toast.error('Please enter some feedback to refine the search.');
      return;
    }
    onRefine(feedback);
    setRefineInput('');
  };

  const removeConstraint = (constraint: string) => {
    setDismissedState((previous) => {
      const base =
        previous.key === constraintContextKey ? previous.values : new Set<string>();
      const next = new Set(base);
      next.add(constraint);
      return { key: constraintContextKey, values: next };
    });
  };

  const historyToggleLabel = isHistoryOpen
    ? 'Hide history'
    : `Show history · ${previousHistory.length} ${
        previousHistory.length === 1 ? 'previous step' : 'previous steps'
      }`;

  return (
    <Flex ref={resultsRef} direction="column" gap={{ base: 6, lg: 8 }} align="stretch">
      <Box as="section" aria-label={isRefined ? 'Analysis history and refinement' : 'Analysis and refinement'}>
        <Box
          as="article"
          bg="surfaceBright"
          borderWidth="1px"
          borderColor="outlineVariant"
          rounded="lg"
          p={{ base: 4, lg: 6 }}
          shadow="sm"
          display="flex"
          flexDirection="column"
          gap={4}
        >
          {isRefined ? (
            <>
              <Box
                rounded="md"
                bg="secondaryContainer"
                borderWidth="1px"
                borderColor="primary"
                p={4}
                display="flex"
                flexDirection="column"
                gap={1}
              >
                <Flex align="center" justify="space-between" gap={2} wrap="wrap">
                  <Flex align="center" gap={1.5} color="primary">
                    <Box as="span" display="inline-flex" aria-hidden="true">
                      <LuSlidersHorizontal size={18} />
                    </Box>
                    <Text
                      as="span"
                      fontFamily="body"
                      fontSize="13px"
                      lineHeight="18px"
                      letterSpacing="0.15px"
                      fontWeight={600}
                    >
                      {refinementTitle}
                    </Text>
                  </Flex>
                  {pinnedCount > 0 ? (
                    <Box
                      as="span"
                      display="inline-flex"
                      rounded="full"
                      bg="tertiaryContainer"
                      color="onTertiaryContainer"
                      px="10px"
                      py="2px"
                      fontFamily="body"
                      fontSize="12px"
                      lineHeight="16px"
                      letterSpacing="0.2px"
                      fontWeight={600}
                    >
                      {pinnedBadge}
                    </Box>
                  ) : null}
                </Flex>
                <RichText
                  fontFamily="body"
                  fontSize="15px"
                  lineHeight="22px"
                  color="onSurface"
                  text={latestAnalysis}
                />
              </Box>

              {visibleConstraints.length > 0 ? (
                <Flex align="center" gap={2} wrap="wrap">
                  <Text
                    as="span"
                    fontFamily="body"
                    fontSize="12px"
                    lineHeight="16px"
                    letterSpacing="0.2px"
                    fontWeight={600}
                    color="onSurfaceVariant"
                    w={{ base: 'full', lg: 'auto' }}
                    mr={{ lg: 1 }}
                  >
                    Active constraints:
                  </Text>
                  {visibleConstraints.map((constraint) => (
                    <Flex
                      key={constraint}
                      as="span"
                      align="center"
                      gap={1}
                      rounded="full"
                      bg="surfaceContainer"
                      color="onSurface"
                      pl={3}
                      pr={1.5}
                      py={1}
                    >
                      <Text
                        as="span"
                        fontFamily="body"
                        fontSize="13px"
                        lineHeight="18px"
                        letterSpacing="0.15px"
                        fontWeight={600}
                      >
                        {constraint}
                      </Text>
                      <Button
                        type="button"
                        variant="plain"
                        aria-label={`Remove constraint ${constraint}`}
                        onClick={() => removeConstraint(constraint)}
                        display="inline-flex"
                        alignItems="center"
                        justifyContent="center"
                        w={5}
                        h={5}
                        p={0}
                        rounded="full"
                        bg="transparent"
                        color="onSurfaceVariant"
                        _hover={{ bg: 'surfaceContainerHigh' }}
                        _focusVisible={{
                          outline: '2px solid',
                          outlineColor: 'primary',
                          outlineOffset: '2px',
                        }}
                        cursor="pointer"
                      >
                        <LuX size={16} aria-hidden="true" />
                      </Button>
                    </Flex>
                  ))}
                </Flex>
              ) : null}

              {previousHistory.length > 0 ? (
                <Box display="flex" flexDirection="column" gap={2}>
                  <Button
                    type="button"
                    variant="plain"
                    aria-expanded={isHistoryOpen}
                    aria-controls="history-panel"
                    onClick={() => setIsHistoryOpen((open) => !open)}
                    w="full"
                    h="auto"
                    display="flex"
                    alignItems="center"
                    justifyContent="space-between"
                    gap={2}
                    rounded="md"
                    bg="surfaceLow"
                    _hover={{ bg: 'surfaceContainer' }}
                    _focusVisible={{
                      outline: '2px solid',
                      outlineColor: 'primary',
                      outlineOffset: '2px',
                    }}
                    px={4}
                    py={2}
                    color="onSurfaceVariant"
                    cursor="pointer"
                    textAlign="left"
                  >
                    <Flex as="span" align="center" gap={2}>
                      <Box as="span" display="inline-flex" aria-hidden="true">
                        <LuHistory size={18} />
                      </Box>
                      <Text
                        as="span"
                        fontFamily="body"
                        fontSize="13px"
                        lineHeight="18px"
                        letterSpacing="0.15px"
                        fontWeight={600}
                      >
                        {historyToggleLabel}
                      </Text>
                    </Flex>
                    <Box as="span" display="inline-flex" aria-hidden="true">
                      {isHistoryOpen ? <LuChevronUp size={20} /> : <LuChevronDown size={20} />}
                    </Box>
                  </Button>
                  {isHistoryOpen ? (
                    <Box
                      id="history-panel"
                      display="grid"
                      gridTemplateColumns={{
                        base: '1fr',
                        md: 'repeat(2, minmax(0, 1fr))',
                      }}
                      gap={2}
                      pt={1}
                    >
                      {previousHistory.map((text, index) => (
                        <Box
                          key={index}
                          rounded="md"
                          bg="surfaceLow"
                          p={4}
                          display="flex"
                          flexDirection="column"
                          gap={1}
                        >
                          <Text
                            fontFamily="body"
                            fontSize="12px"
                            lineHeight="16px"
                            letterSpacing="0.2px"
                            fontWeight={600}
                            color="onSurfaceVariant"
                          >
                            {index === 0 ? 'Initial analysis' : `Refinement #${index}`}
                          </Text>
                          <RichText
                            fontFamily="body"
                            fontSize="15px"
                            lineHeight="22px"
                            color="onSurfaceVariant"
                            text={text}
                          />
                        </Box>
                      ))}
                    </Box>
                  ) : null}
                </Box>
              ) : null}
            </>
          ) : (
            <Flex align="flex-start" justify="space-between" gap={4} wrap="wrap">
              <Box display="flex" flexDirection="column" gap={1} minW={0} flex={1}>
                <Flex align="center" gap={1.5} color="primary">
                  <Box as="span" display="inline-flex" aria-hidden="true">
                    <LuChartBar size={20} />
                  </Box>
                  <Text
                    as="h1"
                    fontFamily="heading"
                    fontSize="16px"
                    lineHeight="22px"
                    fontWeight={600}
                    color="onSurface"
                  >
                    {initialTitle}
                  </Text>
                </Flex>
                <RichText
                  fontFamily="body"
                  fontSize="15px"
                  lineHeight="22px"
                  color="onSurfaceVariant"
                  maxW="prose"
                  text={initialAnalysis}
                />
              </Box>
              <Box
                as="span"
                display="inline-flex"
                rounded="full"
                bg="secondaryContainer"
                color="onSecondaryContainer"
                px={3}
                py={1}
                fontFamily="body"
                fontSize="13px"
                lineHeight="18px"
                letterSpacing="0.15px"
                fontWeight={600}
                fontVariantNumeric="tabular-nums"
                flexShrink={0}
              >
                {initialBadge}
              </Box>
            </Flex>
          )}

          <Box borderTopWidth="1px" borderTopColor="outlineVariant" pt={4}>
            <Box
              as="form"
              onSubmit={handleRefine}
              display="flex"
              flexDirection="column"
              gap={1}
            >
              <Text
                as="span"
                fontFamily="body"
                fontSize="13px"
                lineHeight="18px"
                letterSpacing="0.15px"
                fontWeight={600}
                color="onSurface"
              >
                {refineLabel}
              </Text>
              <Flex
                direction={{ base: 'column', lg: 'row' }}
                align={{ lg: 'center' }}
                gap={2}
                wrap={{ lg: 'wrap' }}
              >
                <Box
                  position="relative"
                  flex={1}
                  minW={{ lg: '240px' }}
                  display="flex"
                  alignItems="center"
                >
                  <Box
                    as="span"
                    position="absolute"
                    left="14px"
                    color="onSurfaceVariant"
                    pointerEvents="none"
                    display="inline-flex"
                    aria-hidden="true"
                  >
                    <LuMessageSquare size={20} />
                  </Box>
                  <Input
                    id="refine-feedback"
                    type="text"
                    maxLength={500}
                    value={refineInput}
                    onChange={(event) => setRefineInput(event.target.value)}
                    placeholder={refinePlaceholder}
                    pl="40px"
                    pr={4}
                    py={2.5}
                    w="full"
                    rounded="full"
                    bg="surfaceLow"
                    borderWidth="1px"
                    borderColor="outlineVariant"
                    fontFamily="body"
                    fontSize="15px"
                    lineHeight="22px"
                    color="onSurface"
                    _placeholder={{ color: 'onSurfaceVariant' }}
                    _focus={{
                      borderColor: 'primary',
                      boxShadow: '0 0 0 3px rgba(0, 55, 176, 0.2)',
                      outline: 'none',
                    }}
                    transition="border-color 120ms ease-out"
                    aria-label="Enter feedback to refine search results"
                  />
                </Box>
                <PillButton
                  type="submit"
                  tone="primary"
                  px={6}
                  py={2.5}
                  w={{ base: 'full', lg: 'auto' }}
                  flexShrink={0}
                  disabled={isSearching}
                >
                  Update results
                </PillButton>
              </Flex>
            </Box>
            {!isRefined ? (
              <Text
                display={{ base: 'none', lg: 'block' }}
                mt={1}
                fontFamily="body"
                fontSize="12px"
                lineHeight="16px"
                letterSpacing="0.2px"
                fontWeight={600}
                color="onSurfaceVariant"
              >
                Tip: pin the cars you like to keep them in the list during updates.
              </Text>
            ) : null}
          </Box>
        </Box>
      </Box>

      <Box
        as="section"
        aria-label={isRefined ? 'Updated models' : 'Recommended models'}
        display="flex"
        flexDirection="column"
        gap={4}
      >
        <Flex align="center" justify="space-between" gap={4} wrap="wrap">
          <Text
            as="h2"
            fontFamily="heading"
            fontSize={{ base: '26px', lg: '24px' }}
            lineHeight={{ base: '32px', lg: '30px' }}
            letterSpacing="-0.25px"
            fontWeight={600}
            color="onSurface"
          >
            {sectionHeading}
          </Text>
          {isRefined ? (
            <Text
              fontFamily="body"
              fontSize="13px"
              lineHeight="18px"
              letterSpacing="0.15px"
              fontWeight={600}
              color="onSurfaceVariant"
            >
              {formatRefinedSummary(pinnedCount, cars.length)}
            </Text>
          ) : (
            <Text
              display={{ base: 'none', lg: 'block' }}
              fontFamily="body"
              fontSize="13px"
              lineHeight="18px"
              letterSpacing="0.15px"
              fontWeight={600}
              color="onSurfaceVariant"
            >
              Sorted by compatibility
            </Text>
          )}
        </Flex>

        <Box
          display="grid"
          gridTemplateColumns={{
            base: '1fr',
            md: isRefined ? 'repeat(2, minmax(0, 1fr))' : '1fr',
            lg: isRefined
              ? 'repeat(4, minmax(0, 1fr))'
              : 'repeat(3, minmax(0, 1fr))',
          }}
          gap={{ base: 4, lg: isRefined ? 4 : 6 }}
          alignItems="stretch"
        >
          {cars.map((car, index) =>
            isRefined ? (
              <RefinedCarCard
                key={`${car.make}-${car.model}-${index}`}
                car={car}
                index={index}
                pinned={pinnedIndices.has(index)}
                onTogglePin={onTogglePin}
              />
            ) : (
              <CarCard
                key={`${car.make}-${car.model}-${index}`}
                car={car}
                index={index}
                pinned={pinnedIndices.has(index)}
                onTogglePin={onTogglePin}
              />
            )
          )}
        </Box>
      </Box>

      {cars.length > 0 ? (
        <ComparisonTable.Provider cars={cars} searchIntent={searchIntent}>
          <Box
            as="section"
            aria-label="Technical specifications comparison"
            display="flex"
            flexDirection="column"
            gap={4}
          >
            <ComparisonTable.Toolbar />
            <ComparisonTable.Root>
              <ComparisonTable.Header />
              <ComparisonTable.Rows />
            </ComparisonTable.Root>
          </Box>
        </ComparisonTable.Provider>
      ) : null}
    </Flex>
  );
}

export default ResultsContainer;
