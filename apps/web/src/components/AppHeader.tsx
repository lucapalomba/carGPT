import type { ReactNode } from 'react';
import { Box, Flex, Text } from '@chakra-ui/react';
import { LuCar } from 'react-icons/lu';

interface AppHeaderProps {
  subtitle?: string;
  children?: ReactNode;
}

function AppHeader({ subtitle, children }: AppHeaderProps) {
  return (
    <Box
      as="header"
      w="full"
      borderBottomWidth="1px"
      borderBottomColor="outlineVariant"
      bg="surfaceBright"
      position="sticky"
      top={0}
      zIndex={20}
    >
      <Flex
        maxW="1200px"
        mx="auto"
        px={{ base: 4, lg: 8 }}
        py={{ base: 3, md: 4 }}
        align="center"
        justify="space-between"
        gap={4}
      >
        <Flex align="center" gap={3} minW={0}>
          <Flex
            w={{ base: 9, md: 10 }}
            h={{ base: 9, md: 10 }}
            rounded="full"
            bg="primary"
            color="onPrimary"
            align="center"
            justify="center"
            flexShrink={0}
            aria-hidden="true"
          >
            <LuCar size={22} />
          </Flex>
          <Flex align="center" gap="10px" wrap="wrap" minW={0}>
            <Text
              as="span"
              fontFamily="heading"
              fontSize="20px"
              lineHeight="26px"
              fontWeight={600}
              color="onSurface"
            >
              CarGPT
            </Text>
            {subtitle ? (
              <Text
                as="span"
                display={{ base: 'none', lg: 'inline' }}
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
          </Flex>
        </Flex>
        {children ? <Box flexShrink={0}>{children}</Box> : null}
      </Flex>
    </Box>
  );
}

export default AppHeader;
