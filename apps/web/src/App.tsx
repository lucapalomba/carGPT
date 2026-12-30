import { Box, Flex, Text, useBreakpointValue } from '@chakra-ui/react';
import { Toaster } from 'react-hot-toast';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LuBadgeCheck, LuRotateCcw, LuX } from 'react-icons/lu';
import AppHeader from './components/AppHeader';
import InitialForm from './components/InitialForm';
import LoadingView from './components/LoadingView';
import NewSearchDialog from './components/NewSearchDialog';
import ResultsContainer from './components/ResultsContainer';
import { PillButton } from './components/ui/buttons';
import { useCarSearch } from './hooks/useCarSearch';
import { usePinnedCars } from './hooks/usePinnedCars';
import { buildConstraintChips } from './utils/carDisplay';

function MarketBadge() {
  const isDesktop = useBreakpointValue({ base: false, lg: true }) ?? false;

  if (!isDesktop) {
    return (
      <Box
        as="span"
        display="inline-flex"
        alignItems="center"
        rounded="full"
        bg="surfaceLow"
        borderWidth="1px"
        borderColor="outlineVariant"
        px="10px"
        py="4px"
        color="onSurfaceVariant"
        fontFamily="body"
        fontSize="12px"
        lineHeight="16px"
        letterSpacing="0.2px"
        fontWeight={600}
      >
        New &amp; Used
      </Box>
    );
  }

  return (
    <Flex
      as="span"
      display="inline-flex"
      align="center"
      gap={1.5}
      rounded="full"
      bg="surfaceLow"
      borderWidth="1px"
      borderColor="outlineVariant"
      px={3}
      py={1.5}
      color="onSurfaceVariant"
    >
      <Box as="span" color="primary" display="inline-flex" aria-hidden="true">
        <LuBadgeCheck size={16} />
      </Box>
      <Text
        as="span"
        fontFamily="body"
        fontSize="13px"
        lineHeight="18px"
        letterSpacing="0.15px"
        fontWeight={600}
      >
        Italian market · EUR
      </Text>
    </Flex>
  );
}

function App() {
  const {
    currentCars,
    analysisHistory,
    searchIntent,
    searchQuery,
    refineQuery,
    progress,
    isSearching,
    view,
    handleSearch,
    refineSearch,
    resetSearch,
    cancelSearch,
  } = useCarSearch();

  const {
    pinnedIndices,
    togglePin,
    updatePinnedIndices,
    getPinnedCars,
  } = usePinnedCars(currentCars);

  const [isNewSearchDialogOpen, setIsNewSearchDialogOpen] = useState(false);

  useEffect(() => {
    if (currentCars.length > 0) {
      updatePinnedIndices(currentCars);
    }
  }, [currentCars, updatePinnedIndices]);

  const handleSearchSubmit = useCallback(
    async (requirements: string) => {
      try {
        await handleSearch(requirements);
      } catch (error) {
        console.error('Error during search:', error);
      }
    },
    [handleSearch]
  );

  const handleRefineSearch = useCallback(
    async (feedback: string) => {
      try {
        const pinnedCars = getPinnedCars();
        await refineSearch(feedback, pinnedCars);
      } catch (error) {
        console.error('Error during refine search:', error);
      }
    },
    [getPinnedCars, refineSearch]
  );

  const handleConfirmNewSearch = useCallback(() => {
    setIsNewSearchDialogOpen(false);
    void resetSearch();
  }, [resetSearch]);

  const activeConstraints = useMemo(
    () => buildConstraintChips(searchIntent),
    [searchIntent]
  );

  const showLoading = isSearching;
  const isInitialLoading = view === 'form' && isSearching;
  const isRefined = analysisHistory.length > 1;

  const subtitle = isInitialLoading || view === 'form'
    ? 'Car Assistant · New & Used'
    : isRefined
      ? 'Updated results'
      : 'Your ideal cars';

  return (
    <Box minH="100vh" bg="surface" color="onSurface" fontFamily="body">
      <Toaster position="top-right" />
      <AppHeader subtitle={subtitle}>
        {showLoading ? (
          <PillButton
            tone="secondary"
            px={{ base: 3.5, lg: 6 }}
            py={{ base: 1.5, lg: 2 }}
            fontSize={{ base: '13px', lg: '15px' }}
            display="inline-flex"
            alignItems="center"
            gap={2}
            onClick={cancelSearch}
          >
            <LuX size={18} aria-hidden="true" />
            <Box as="span">Cancel</Box>
          </PillButton>
        ) : view === 'results' ? (
          <PillButton
            tone="secondary"
            px={{ base: 3.5, lg: 6 }}
            py={{ base: 1.5, lg: 2 }}
            fontSize={{ base: '13px', lg: '15px' }}
            display="inline-flex"
            alignItems="center"
            gap={1.5}
            onClick={() => setIsNewSearchDialogOpen(true)}
          >
            <LuRotateCcw size={18} aria-hidden="true" />
            <Box as="span">New search</Box>
          </PillButton>
        ) : (
          <MarketBadge />
        )}
      </AppHeader>

      <Box
        as="main"
        w="full"
        maxW="1200px"
        mx="auto"
        px={{ base: 4, lg: 8 }}
        py={
          showLoading || view === 'form'
            ? { base: 6, lg: 12 }
            : { base: 6, lg: 8 }
        }
      >
        {showLoading ? (
          <LoadingView
            requirements={view === 'results' ? refineQuery : searchQuery}
            variant={view === 'results' ? 'refine' : 'search'}
            progress={progress}
          />
        ) : view === 'form' ? (
          <InitialForm
            onSearch={handleSearchSubmit}
            isSearching={isSearching}
            initialRequirements={searchQuery}
          />
        ) : (
          <ResultsContainer
            cars={currentCars}
            analysisHistory={analysisHistory}
            activeConstraints={activeConstraints}
            searchIntent={searchIntent}
            pinnedIndices={pinnedIndices}
            onTogglePin={togglePin}
            onRefine={handleRefineSearch}
            isSearching={isSearching}
          />
        )}
      </Box>

      <NewSearchDialog
        open={isNewSearchDialogOpen}
        pinnedCars={getPinnedCars()}
        onOpenChange={setIsNewSearchDialogOpen}
        onConfirm={handleConfirmNewSearch}
      />
    </Box>
  );
}

export default App;
