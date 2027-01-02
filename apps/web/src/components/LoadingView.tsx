import { useEffect, useState } from 'react';
import { Box, Flex, Text, useBreakpointValue } from '@chakra-ui/react';
import {
  LuCircleCheck,
  LuFileText,
  LuImage,
  LuLanguages,
  LuLayers,
  LuScale,
  LuSearch,
  LuSparkles,
} from 'react-icons/lu';
import type { IconType } from 'react-icons';
import type { SearchProgress, SearchProgressStage } from '@cargpt/shared';

interface LoadingViewProps {
  requirements: string;
  variant?: 'search' | 'refine';
  progress?: SearchProgress | null;
}

type LoadingStepKey = Exclude<SearchProgressStage, 'idle' | 'done' | 'error'>;

interface LoadingStep {
  key: LoadingStepKey;
  icon: IconType;
  label: string;
}

const SEARCH_STEPS: LoadingStep[] = [
  { key: 'intent', icon: LuSearch, label: 'Analysing your request and constraints' },
  { key: 'suggestion', icon: LuLayers, label: 'Finding matching new and used models' },
  { key: 'elaboration', icon: LuFileText, label: 'Elaborating specs, prices and market data' },
  { key: 'translation', icon: LuLanguages, label: 'Translating results and building marketplace links' },
  { key: 'images', icon: LuImage, label: 'Finding car images' },
  { key: 'judge', icon: LuScale, label: 'Evaluating the recommendations' },
];

const REFINE_STEPS: LoadingStep[] = [
  { key: 'intent', icon: LuSearch, label: 'Reading your feedback and updating constraints' },
  { key: 'suggestion', icon: LuLayers, label: 'Re-evaluating models and compatibility scores' },
  { key: 'elaboration', icon: LuFileText, label: 'Refreshing specs and prices for pinned and new cars' },
  { key: 'translation', icon: LuLanguages, label: 'Translating updated results and marketplace links' },
  { key: 'images', icon: LuImage, label: 'Refreshing car images' },
  { key: 'judge', icon: LuScale, label: 'Evaluating the updated recommendations' },
];

const SKELETON_CARDS = [0, 1, 2];

function LoadingView({
  requirements,
  variant = 'search',
  progress = null,
}: LoadingViewProps) {
  const isRefining = variant === 'refine';
  const steps = isRefining ? REFINE_STEPS : SEARCH_STEPS;
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const timer = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const heading =
    useBreakpointValue(
      isRefining
        ? {
            base: 'Updating results...',
            lg: 'The agent is updating your results',
          }
        : {
            base: 'Search in progress...',
            lg: 'The agent is finding the best cars for you',
          }
    ) ?? (isRefining ? 'Updating results...' : 'Search in progress...');
  const subtitle =
    useBreakpointValue(
      isRefining
        ? {
            base: 'Re-evaluating models with your feedback.',
            lg: 'We are re-evaluating models and comparison scores using your feedback.',
          }
        : {
            base: 'Comparing new and used models in Italy.',
            lg: 'We are comparing new and used models on the Italian market based on your criteria.',
          }
    ) ?? '';

  const serverStage = progress?.active ? progress.stage : 'intent';
  const isDone = progress?.active === false && progress?.stage === 'done';
  const stageIndex = steps.findIndex((step) => step.key === serverStage);
  const activeIndex = isDone ? steps.length : Math.max(0, stageIndex);
  const progressPercent = isDone
    ? 100
    : Math.round(((activeIndex + 1) / steps.length) * 100);

  const details = progress?.details ?? {};
  const detailItems: string[] = [];
  if (details.country) detailItems.push(`Market: ${details.country}`);
  if (details.budget) detailItems.push(`Budget: ${details.budget}`);
  if (typeof details.candidates === 'number') {
    detailItems.push(`${details.candidates} candidate models`);
  }
  if (typeof details.carCount === 'number') {
    detailItems.push(`${details.carCount} cars`);
  }
  if (progress && progress.attempt > 1 && progress.maxAttempts > 1) {
    detailItems.push(`Evaluation pass ${progress.attempt}/${progress.maxAttempts}`);
  }

  return (
    <Flex direction="column" align="center" gap={8} py={{ base: 0, lg: 4 }}>
      <Box
        w="full"
        maxW="2xl"
        bg="surfaceBright"
        borderWidth="1px"
        borderColor="outlineVariant"
        rounded="lg"
        p={{ base: 6, md: 8 }}
        shadow="sm"
        display="flex"
        flexDirection="column"
        gap={6}
      >
        <Flex align="center" gap={4}>
          <Flex
            w={12}
            h={12}
            rounded="full"
            bg="secondaryContainer"
            color="primary"
            align="center"
            justify="center"
            flexShrink={0}
            aria-hidden="true"
          >
            <LuSparkles size={26} />
          </Flex>
          <Box minW={0}>
            <Text
              as="h1"
              fontFamily="heading"
              fontSize={{ base: '20px', md: '24px' }}
              lineHeight={{ base: '26px', md: '30px' }}
              fontWeight={600}
              color="onSurface"
            >
              {heading}
            </Text>
            <Text fontFamily="body" fontSize="15px" lineHeight="22px" color="onSurfaceVariant">
              {subtitle}
            </Text>
          </Box>
        </Flex>

        <Box
          rounded="md"
          bg="surfaceLow"
          borderWidth="1px"
          borderColor="outlineVariant"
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
            {isRefining ? 'Your feedback' : 'Your request'}
          </Text>
          <Text fontFamily="body" fontSize="15px" lineHeight="22px" color="onSurface">
            &ldquo;{requirements || '—'}&rdquo;
          </Text>
        </Box>

        <Box display="flex" flexDirection="column" gap={2}>
          <Flex align="center" justify="space-between" gap={2} wrap="wrap">
            <Text
              role="status"
              aria-live="polite"
              fontFamily="body"
              fontSize="12px"
              lineHeight="16px"
              letterSpacing="0.2px"
              fontWeight={600}
              color="onSurfaceVariant"
            >
              {isDone
                ? 'Done'
                : `Step ${Math.min(activeIndex + 1, steps.length)} of ${steps.length}`}
              {progress?.active || isDone ? '' : ' · connecting...'}
            </Text>
            <Text
              fontFamily="mono"
              fontSize="12px"
              lineHeight="16px"
              fontWeight={500}
              color="onSurfaceVariant"
              fontVariantNumeric="tabular-nums"
            >
              {elapsedSeconds}s elapsed
            </Text>
          </Flex>
          <Box
            role="progressbar"
            aria-label="Search progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
            aria-valuetext={`${progressPercent}% — ${
              isDone ? 'Done' : `Step ${Math.min(activeIndex + 1, steps.length)} of ${steps.length}: ${steps[Math.min(activeIndex, steps.length - 1)]?.label ?? ''}`
            }`}
            w="full"
            h={2}
            rounded="full"
            bg="surfaceContainer"
            overflow="hidden"
          >
            <Box
              h="full"
              rounded="full"
              bg="primary"
              width={`${progressPercent}%`}
              transition="width 240ms cubic-bezier(0.2, 0, 0, 1)"
            />
          </Box>
          {detailItems.length > 0 ? (
            <Flex gap={2} wrap="wrap" pt={1}>
              {detailItems.map((item) => (
                <Box
                  key={item}
                  as="span"
                  display="inline-flex"
                  rounded="full"
                  bg="surfaceLow"
                  borderWidth="1px"
                  borderColor="outlineVariant"
                  px={3}
                  py={1}
                  fontFamily="body"
                  fontSize="12px"
                  lineHeight="16px"
                  letterSpacing="0.2px"
                  fontWeight={600}
                  color="onSurfaceVariant"
                >
                  {item}
                </Box>
              ))}
            </Flex>
          ) : null}
        </Box>

        <Box as="ol" display="flex" flexDirection="column" gap={2} aria-label="Search progress steps">
          {steps.map((step, index) => {
            const Icon = step.icon;
            const isComplete = isDone || index < activeIndex;
            const isActive = !isDone && index === activeIndex;
            return (
              <Flex
                as="li"
                key={step.key}
                align="center"
                gap={3}
                rounded="md"
                px={4}
                py={3}
                bg={
                  isComplete
                    ? 'successContainer'
                    : isActive
                      ? 'secondaryContainer'
                      : 'surfaceLow'
                }
                borderWidth={isActive ? '1px' : 0}
                borderColor={isActive ? 'primary' : undefined}
              >
                <Box
                  as="span"
                  color={isComplete ? 'success' : isActive ? 'primary' : 'onSurfaceVariant'}
                  flexShrink={0}
                  aria-hidden="true"
                  display="inline-flex"
                >
                  {isComplete ? <LuCircleCheck size={20} /> : <Icon size={20} />}
                </Box>
                <Text
                  fontFamily="body"
                  fontSize="15px"
                  lineHeight="20px"
                  letterSpacing="0.1px"
                  fontWeight={600}
                  color={
                    isComplete
                      ? 'onSuccessContainer'
                      : isActive
                        ? 'onSecondaryContainer'
                        : 'onSurfaceVariant'
                  }
                >
                  {index + 1}. {step.label}
                </Text>
              </Flex>
            );
          })}
        </Box>
      </Box>

      <Box
        aria-hidden="true"
        w="full"
        display="grid"
        gridTemplateColumns={{ base: '1fr', lg: 'repeat(3, 1fr)' }}
        gap={6}
        opacity={0.6}
      >
        {SKELETON_CARDS.map((index) => (
          <Box
            key={index}
            display={{ base: index === 0 ? 'flex' : 'none', lg: 'flex' }}
            flexDirection="column"
            gap={4}
            rounded="lg"
            bg="surfaceBright"
            borderWidth="1px"
            borderColor="outlineVariant"
            p={6}
          >
            <Box h={6} w="2/3" rounded="md" bg="surfaceContainer" />
            <Box h={36} w="full" rounded="md" bg="surfaceLow" />
            <Box h={4} w="full" rounded="md" bg="surfaceContainer" />
            <Box h={4} w="4/5" rounded="md" bg="surfaceContainer" />
          </Box>
        ))}
      </Box>
    </Flex>
  );
}

export default LoadingView;
