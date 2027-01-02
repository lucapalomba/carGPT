import { createContext, use, useRef, useState } from 'react';
import {
  Box,
  Button,
  Flex,
  Grid,
  Text,
  Textarea,
  useBreakpointValue,
} from '@chakra-ui/react';
import type { IconType } from 'react-icons';
import {
  LuArrowUpRight,
  LuBuilding2,
  LuCircleAlert,
  LuLightbulb,
  LuMountain,
  LuSparkles,
  LuUsers,
} from 'react-icons/lu';
import { EXAMPLES, type ExampleScenario } from '../constants/examples';
import { PillButton } from './ui/buttons';

interface InitialFormContextValue {
  requirements: string;
  setRequirements: (value: string) => void;
  selectedExample: string | null;
  selectExample: (example: ExampleScenario) => void;
  isSearching: boolean;
  onSearch: (requirements: string) => void;
  error: string | null;
  setError: (message: string | null) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

const InitialFormContext = createContext<InitialFormContextValue | null>(null);

function useInitialForm(): InitialFormContextValue {
  const context = use(InitialFormContext);
  if (!context) {
    throw new Error('InitialForm components must be used within an InitialForm.Root');
  }
  return context;
}

interface InitialFormRootProps {
  children: React.ReactNode;
  onSearch: (requirements: string) => void;
  isSearching: boolean;
  initialRequirements?: string;
}

function InitialFormRoot({
  children,
  onSearch,
  isSearching,
  initialRequirements = '',
}: InitialFormRootProps) {
  const [requirements, setRequirementsState] = useState(initialRequirements);
  const [selectedExample, setSelectedExample] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const setRequirements = (value: string) => {
    setRequirementsState(value);
    setSelectedExample(null);
    if (error) setError(null);
  };

  const selectExample = (example: ExampleScenario) => {
    setRequirementsState(example.prompt);
    setSelectedExample(example.id);
    setError(null);
    textareaRef.current?.focus();
  };

  return (
    <InitialFormContext
      value={{
        requirements,
        setRequirements,
        selectedExample,
        selectExample,
        isSearching,
        onSearch,
        error,
        setError,
        textareaRef,
      }}
    >
      <Grid
        w="full"
        maxW="1200px"
        mx="auto"
        gridTemplateColumns={{ base: '1fr', lg: 'repeat(12, 1fr)' }}
        gap={{ base: 6, lg: 8 }}
        alignItems="start"
      >
        {children}
      </Grid>
    </InitialFormContext>
  );
}

function InitialFormHeader() {
  const heading =
    useBreakpointValue({
      base: "Describe the car you're looking for.",
      lg: "Describe the car you're looking for, the agent handles the rest.",
    }) ?? "Describe the car you're looking for.";
  const subtitle =
    useBreakpointValue({
      base: "Explain how you'll use it and your budget: the agent compares new and used models to find the best fit.",
      lg: "Tell us how you'll use it, how many of you there are and your budget: we compare new and used models to suggest only those truly suited to you.",
    }) ?? '';

  return (
    <Box
      gridColumn={{ base: 'span 1', lg: 'span 7' }}
      gridRow={{ lg: 1 }}
      display="flex"
      flexDirection="column"
      gap={2}
      minW={0}
    >
      <Text
        as="h1"
        fontFamily="heading"
        fontWeight={700}
        fontSize={{ base: '32px', lg: '44px' }}
        lineHeight={{ base: '38px', lg: '50px' }}
        letterSpacing={{ base: '-0.5px', lg: '-0.75px' }}
        color="onSurface"
        textWrap="balance"
      >
        {heading}
      </Text>
      <Text
        fontFamily="body"
        fontSize={{ base: '15px', lg: '17px' }}
        lineHeight={{ base: '22px', lg: '26px' }}
        color="onSurfaceVariant"
        maxW="prose"
      >
        {subtitle}
      </Text>
    </Box>
  );
}

function InitialFormPromptCard() {
  const {
    requirements,
    setRequirements,
    isSearching,
    onSearch,
    error,
    setError,
    textareaRef,
  } = useInitialForm();
  const placeholder =
    useBreakpointValue({
      base: 'e.g. Family car for 4 people, large boot, budget €25,000-35,000...',
      lg: "e.g. I'm looking for a reliable family car for 2 adults and 2 kids, large boot for at least 3 suitcases, safe and economical for 50 km a day, budget €25,000-35,000...",
    }) ?? '';
  const helper =
    useBreakpointValue({
      base: 'The more detail you add, the better the suggestions.',
      lg: 'The more detail you add, the more accurate the suggested models will be.',
    }) ?? '';

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = requirements.trim();
    if (trimmed.length < 10) {
      setError(
        'Please describe your requirements in more detail (at least 10 characters)'
      );
      textareaRef.current?.focus();
      return;
    }
    setError(null);
    onSearch(trimmed);
  };

  return (
    <Box
      as="article"
      gridColumn={{ base: 'span 1', lg: 'span 7' }}
      gridRow={{ lg: 2 }}
      bg="surfaceBright"
      borderWidth="1px"
      borderColor="outlineVariant"
      rounded="lg"
      p={{ base: 4, lg: 6 }}
      shadow="sm"
      minW={0}
    >
      <Box
        as="form"
        id="search-form"
        onSubmit={handleSubmit}
        display="flex"
        flexDirection="column"
        gap={4}
      >
        <Box display="flex" flexDirection="column" gap={1}>
          <Text
            as="span"
            id="requirements-label"
            fontFamily="heading"
            fontSize="16px"
            lineHeight="22px"
            fontWeight={600}
            color="onSurface"
          >
            Describe your requirements
          </Text>
          <Textarea
            ref={textareaRef}
            id="requirements"
            name="requirements"
            rows={5}
            maxLength={1000}
            p={{ base: 3, lg: 4 }}
            rounded="md"
            bg="surfaceLow"
            borderWidth="1px"
            borderColor="outlineVariant"
            fontFamily="body"
            fontSize={{ base: '15px', lg: '17px' }}
            lineHeight={{ base: '22px', lg: '26px' }}
            color="onSurface"
            placeholder={placeholder}
            _placeholder={{ color: 'onSurfaceVariant' }}
            _focus={{
              borderColor: 'primary',
              boxShadow: '0 0 0 3px rgba(0, 55, 176, 0.2)',
              outline: 'none',
            }}
            transition="border-color 120ms ease-out"
            resize="vertical"
            minH="150px"
            value={requirements}
            onChange={(event) => setRequirements(event.target.value)}
            autoComplete="off"
            aria-labelledby="requirements-label"
            aria-describedby="requirements-help"
            aria-required="true"
            aria-invalid={Boolean(error)}
          />
        </Box>

        {error ? (
          <Flex
            role="alert"
            align="center"
            gap={2}
            rounded="md"
            bg="errorContainer"
            color="onErrorContainer"
            px={4}
            py={2.5}
          >
            <Box as="span" display="inline-flex" flexShrink={0} aria-hidden="true">
              <LuCircleAlert size={18} />
            </Box>
            <Text
              fontFamily="body"
              fontSize="13px"
              lineHeight="18px"
              letterSpacing="0.15px"
              fontWeight={600}
            >
              {error}
            </Text>
          </Flex>
        ) : null}

        <Flex
          direction={{ base: 'column-reverse', lg: 'row' }}
          align={{ base: 'stretch', lg: 'center' }}
          justify={{ lg: 'space-between' }}
          gap={4}
          pt={1}
        >
          <Flex
            id="requirements-help"
            align="center"
            gap={1}
            color="onSurfaceVariant"
            minW={0}
          >
            <Box as="span" color="accent" flexShrink={0} display="inline-flex" aria-hidden="true">
              <LuLightbulb size={18} />
            </Box>
            <Text
              fontFamily="body"
              fontSize="13px"
              lineHeight="18px"
              letterSpacing="0.15px"
              fontWeight={600}
            >
              {helper}
            </Text>
          </Flex>
          <PillButton
            type="submit"
            tone="primary"
            px={6}
            py={3}
            display="inline-flex"
            alignItems="center"
            justifyContent="center"
            gap={2}
            w={{ base: 'full', lg: 'auto' }}
            flexShrink={0}
            disabled={isSearching}
          >
            <LuSparkles size={20} aria-hidden="true" />
            <Box as="span">Find my perfect cars</Box>
          </PillButton>
        </Flex>
      </Box>
    </Box>
  );
}

const EXAMPLE_ICONS: Record<ExampleScenario['icon'], IconType> = {
  family: LuUsers,
  city: LuBuilding2,
  outdoor: LuMountain,
};

function ScenarioCard({ example }: { example: ExampleScenario }) {
  const { selectedExample, selectExample } = useInitialForm();
  const selected = selectedExample === example.id;
  const description =
    useBreakpointValue({
      base: example.mobileDescription,
      lg: example.description,
    }) ?? example.mobileDescription;
  const Icon = EXAMPLE_ICONS[example.icon];

  return (
    <Button
      type="button"
      variant="plain"
      data-testid={`scenario-${example.id}`}
      aria-pressed={selected}
      onClick={() => selectExample(example)}
      textAlign="left"
      cursor="pointer"
      w="full"
      h="auto"
      whiteSpace="normal"
      justifyContent="flex-start"
      alignItems="stretch"
      bg={selected ? 'secondaryContainer' : 'surfaceBright'}
      borderWidth="1px"
      borderColor={selected ? 'primary' : 'outlineVariant'}
      _hover={{ borderColor: 'primary', bg: selected ? 'secondaryContainer' : 'surfaceLow' }}
      _focusVisible={{ outline: '2px solid', outlineColor: 'primary', outlineOffset: '2px' }}
      rounded="lg"
      p={4}
      display="flex"
      flexDirection="column"
      gap={1}
      transition="background-color 120ms ease-out, border-color 120ms ease-out"
    >
      <Flex as="span" align="center" justify="space-between" gap={2} w="full">
        <Flex as="span" align="center" gap={2} minW={0}>
          <Box as="span" color="primary" display="inline-flex" flexShrink={0} aria-hidden="true">
            <Icon size={20} />
          </Box>
          <Text
            as="span"
            fontFamily="heading"
            fontSize="16px"
            lineHeight="22px"
            fontWeight={600}
            color="onSurface"
          >
            {example.title}
          </Text>
        </Flex>
        <Box
          as="span"
          color="onSurfaceVariant"
          display="inline-flex"
          flexShrink={0}
          aria-hidden="true"
        >
          <LuArrowUpRight size={18} />
        </Box>
      </Flex>
      <Text
        as="span"
        fontFamily="body"
        fontSize="15px"
        lineHeight="22px"
        color="onSurfaceVariant"
      >
        {description}
      </Text>
    </Button>
  );
}

function InitialFormExamples() {
  const heading =
    useBreakpointValue({ base: 'Example prompts', lg: 'Or try a scenario' }) ??
    'Example prompts';
  const hint =
    useBreakpointValue({ base: 'Tap to use', lg: 'Click to fill' }) ?? '';

  return (
    <Box
      as="aside"
      gridColumn={{ base: 'span 1', lg: 'span 5' }}
      gridRow={{ lg: '1 / span 2' }}
      display="flex"
      flexDirection="column"
      gap={{ base: 2, lg: 4 }}
      minW={0}
    >
      <Flex align="center" justify="space-between" gap={2} wrap="wrap">
        <Text
          as="h2"
          fontFamily="heading"
          fontSize="16px"
          lineHeight="22px"
          fontWeight={600}
          color="onSurface"
        >
          {heading}
        </Text>
        <Text
          fontFamily="body"
          fontSize="12px"
          lineHeight="16px"
          letterSpacing="0.2px"
          fontWeight={600}
          color="onSurfaceVariant"
        >
          {hint}
        </Text>
      </Flex>
      <Flex direction="column" gap={{ base: 2, lg: 4 }}>
        {EXAMPLES.map((example) => (
          <ScenarioCard key={example.id} example={example} />
        ))}
      </Flex>
    </Box>
  );
}

interface InitialFormProps {
  onSearch: (requirements: string) => void;
  isSearching: boolean;
  initialRequirements?: string;
}

function InitialForm({ onSearch, isSearching, initialRequirements }: InitialFormProps) {
  return (
    <InitialForm.Root
      onSearch={onSearch}
      isSearching={isSearching}
      initialRequirements={initialRequirements}
    >
      <InitialForm.Header />
      <InitialForm.PromptCard />
      <InitialForm.Examples />
    </InitialForm.Root>
  );
}

InitialForm.Root = InitialFormRoot;
InitialForm.Header = InitialFormHeader;
InitialForm.PromptCard = InitialFormPromptCard;
InitialForm.Examples = InitialFormExamples;

export default InitialForm;
