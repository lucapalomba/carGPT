import { Box, Dialog, Flex, Portal, Text } from '@chakra-ui/react';
import { LuTriangleAlert } from 'react-icons/lu';
import type { Car } from '@cargpt/shared';
import { formatPinnedNames } from '../utils/carDisplay';
import { PillButton } from './ui/buttons';

interface NewSearchDialogProps {
  open: boolean;
  pinnedCars: Pick<Car, 'make' | 'model'>[];
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

function buildDescription(pinnedCars: Pick<Car, 'make' | 'model'>[]): string {
  const pinnedNames = formatPinnedNames(pinnedCars);
  if (pinnedNames) {
    return `You will lose the current results, your refinements and the pinned cars (${pinnedNames}). This action cannot be undone.`;
  }
  return 'You will lose the current results and your refinements. This action cannot be undone.';
}

function NewSearchDialog({
  open,
  pinnedCars,
  onOpenChange,
  onConfirm,
}: NewSearchDialogProps) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(details) => onOpenChange(details.open)}
      role="alertdialog"
      placement="center"
    >
      <Portal>
        <Dialog.Backdrop bg="bg.overlay" />
        <Dialog.Positioner p={4}>
          <Dialog.Content
            maxW="md"
            w="full"
            rounded="lg"
            bg="surfaceBright"
            borderWidth="1px"
            borderColor="outlineVariant"
            p={{ base: 6, md: 8 }}
            shadow="xl"
            display="flex"
            flexDirection="column"
            gap={4}
          >
            <Flex align="flex-start" gap={4}>
              <Flex
                w={11}
                h={11}
                rounded="full"
                bg="errorContainer"
                color="error"
                align="center"
                justify="center"
                flexShrink={0}
                aria-hidden="true"
              >
                <LuTriangleAlert size={22} />
              </Flex>
              <Box minW={0}>
                <Dialog.Title
                  fontFamily="heading"
                  fontSize="20px"
                  lineHeight="26px"
                  fontWeight={600}
                  color="onSurface"
                >
                  Start a new search?
                </Dialog.Title>
                <Dialog.Description
                  mt={1}
                  fontFamily="body"
                  fontSize="15px"
                  lineHeight="22px"
                  color="onSurfaceVariant"
                >
                  {buildDescription(pinnedCars)}
                </Dialog.Description>
              </Box>
            </Flex>

            <Flex
              as="footer"
              direction={{ base: 'column-reverse', md: 'row' }}
              justify={{ md: 'flex-end' }}
              align="stretch"
              gap={2}
              pt={2}
            >
              <PillButton
                tone="secondary"
                px={6}
                py={2.5}
                w={{ base: 'full', md: 'auto' }}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </PillButton>
              <PillButton
                tone="destructive"
                px={6}
                py={2.5}
                w={{ base: 'full', md: 'auto' }}
                onClick={onConfirm}
              >
                Yes, start over
              </PillButton>
            </Flex>

            <Text srOnly>Press Esc to cancel.</Text>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}

export default NewSearchDialog;
