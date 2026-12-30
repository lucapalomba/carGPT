import { createSystem, defaultConfig, defineConfig } from "@chakra-ui/react"

const customConfig = defineConfig({
  globalCss: {
    body: {
      bg: "surface",
      color: "onSurface",
    },
  },
  theme: {
    tokens: {
      colors: {
        brand: { value: "#0037B0" },
        primary: { value: "#0037B0" },
        primaryContainer: { value: "#1D4ED8" },
        onPrimary: { value: "#FFFFFF" },
        secondary: { value: "#4D5B94" },
        secondaryContainer: { value: "#E0E7FF" },
        onSecondaryContainer: { value: "#1E293B" },
        tertiary: { value: "#C2410C" },
        tertiaryContainer: { value: "#FFEDD5" },
        onTertiaryContainer: { value: "#7C2D12" },
        success: { value: "#15803D" },
        successContainer: { value: "#DCFCE7" },
        onSuccessContainer: { value: "#14532D" },
        error: { value: "#BA1A1A" },
        errorContainer: { value: "#FFDAD6" },
        onErrorContainer: { value: "#93000A" },
        accent: { value: "#EA580C" },
        surface: { value: "#F5F6F8" },
        surfaceBright: { value: "#FFFFFF" },
        surfaceLow: { value: "#F3F4F6" },
        surfaceContainer: { value: "#EDEEF0" },
        surfaceContainerHigh: { value: "#E7E8EA" },
        onSurface: { value: "#191C1E" },
        onSurfaceVariant: { value: "#434655" },
        outline: { value: "#747686" },
        outlineVariant: { value: "#D1D5DB" },
      },
      fonts: {
        heading: { value: "'Outfit', system-ui, sans-serif" },
        body: { value: "'Source Sans 3', system-ui, sans-serif" },
        mono: { value: "'JetBrains Mono', ui-monospace, monospace" },
      },
    },
    semanticTokens: {
      colors: {
        brand: {
          solid: { value: "{colors.primary}" },
          contrast: { value: "{colors.onPrimary}" },
          fg: { value: "{colors.primary}" },
          muted: { value: "{colors.secondaryContainer}" },
          subtle: { value: "{colors.surfaceLow}" },
          emphasized: { value: "{colors.primaryContainer}" },
          focus: { value: "{colors.primary}" },
        },
        fg: {
          DEFAULT: { value: "{colors.onSurface}" },
          muted: { value: "{colors.onSurfaceVariant}" },
          subtle: { value: "{colors.outline}" },
          inverted: { value: "{colors.onPrimary}" },
          contrast: { value: "{colors.onPrimary}" },
          error: { value: "{colors.error}" },
          success: { value: "{colors.success}" },
        },
        bg: {
          canvas: { value: "{colors.surface}" },
          panel: { value: "{colors.surfaceBright}" },
          subtle: { value: "{colors.surfaceLow}" },
          muted: { value: "{colors.surfaceLow}" },
          overlay: { value: "rgba(25, 28, 30, 0.5)" },
        },
        border: {
          DEFAULT: { value: "{colors.outlineVariant}" },
          emphasized: { value: "{colors.outlineVariant}" },
          subtle: { value: "{colors.surfaceContainer}" },
        },
      },
    },
  },
})

export const system = createSystem(defaultConfig, customConfig)
