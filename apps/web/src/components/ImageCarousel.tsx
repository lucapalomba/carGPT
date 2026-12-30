import React, { useState, useCallback, useEffect } from 'react';
import { Box, Image, IconButton, Flex } from '@chakra-ui/react';
import { LuChevronLeft, LuChevronRight } from 'react-icons/lu';

interface ImageCarouselProps {
  images: Array<{
    url: string;
    thumbnailUrl?: string;
    source?: string;
    sourceUrl?: string;
  }>;
  height?: string | Record<string, string>;
}

const ImageCarousel: React.FC<ImageCarouselProps> = ({ images, height = '44' }) => {
  const [currentIndex, setCurrentIndex] = useState(0);

  // Read the length defensively: the hooks below run before the empty-state
  // early return, so a bare `images.length` here would throw on `undefined`
  // and make the `!images` guard further down unreachable.
  const count = images?.length ?? 0;

  const nextSlide = useCallback(() => {
    if (!count) return;
    setCurrentIndex((prevIndex) => (prevIndex + 1) % count);
  }, [count]);

  const prevSlide = useCallback(() => {
    if (!count) return;
    setCurrentIndex((prevIndex) => (prevIndex - 1 + count) % count);
  }, [count]);

  // Handle keyboard navigation
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        prevSlide();
        event.preventDefault();
      } else if (event.key === 'ArrowRight') {
        nextSlide();
        event.preventDefault();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [nextSlide, prevSlide]);

  if (!images || images.length === 0) {
    return (
      <Flex
        w="full"
        h={height}
        bg="surfaceLow"
        borderRadius="md"
        alignItems="center"
        justifyContent="center"
        color="onSurfaceVariant"
        fontSize="sm"
        role="img"
        aria-label="No images available"
      >
        No images available
      </Flex>
    );
  }

  return (
    <Box
      position="relative"
      role="group"
      w="full"
      h={height}
      overflow="hidden"
      borderRadius="md"
      bg="surfaceLow"
      tabIndex={0}
      touchAction="manipulation"
      aria-label={`Image carousel ${currentIndex + 1} of ${images.length}`}
      aria-roledescription="carousel"
    >
      <Image
        src={images[currentIndex].url}
        alt={`Car image ${currentIndex + 1} of ${images.length}`}
        loading="lazy"
        w="full"
        h="full"
        objectFit="cover"
        transition="opacity 0.5s"
      />

      {images.length > 1 && (
        <>
          <IconButton
            aria-label="Previous image"
            onClick={prevSlide}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                prevSlide();
                e.preventDefault();
              }
            }}
            position="absolute"
            left={2}
            top="50%"
            transform="translateY(-50%)"
            bg="bg.overlay"
            color="onPrimary"
            size="sm"
            rounded="full"
            opacity={0}
            _hover={{ bg: 'bg.overlay' }}
            _groupHover={{ opacity: 1 }}
            _focusVisible={{ opacity: 1 }}
            transition="opacity 0.2s"
          >
            <LuChevronLeft size={18} aria-hidden="true" />
          </IconButton>
          <IconButton
            aria-label="Next image"
            onClick={nextSlide}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                nextSlide();
                e.preventDefault();
              }
            }}
            position="absolute"
            right={2}
            top="50%"
            transform="translateY(-50%)"
            bg="bg.overlay"
            color="onPrimary"
            size="sm"
            rounded="full"
            opacity={0}
            _hover={{ bg: 'bg.overlay' }}
            _groupHover={{ opacity: 1 }}
            _focusVisible={{ opacity: 1 }}
            transition="opacity 0.2s"
          >
            <LuChevronRight size={18} aria-hidden="true" />
          </IconButton>
          <Flex
            position="absolute"
            bottom={2}
            left="50%"
            transform="translateX(-50%)"
            gap={1}
            role="tablist"
            aria-label="Image navigation dots"
          >
            {images.map((_, idx) => (
              <Box
                key={idx}
                w="1.5"
                h="1.5"
                rounded="full"
                bg={idx === currentIndex ? 'onPrimary' : 'outline'}
                role="tab"
                aria-selected={idx === currentIndex}
                aria-label={`Go to image ${idx + 1}`}
                cursor="pointer"
                onClick={() => setCurrentIndex(idx)}
                tabIndex={idx === currentIndex ? -1 : 0}
              />
            ))}
          </Flex>
        </>
      )}
    </Box>
  );
};

export default ImageCarousel;
