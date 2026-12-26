import type { Locator } from "@playwright/test";

/**
 * Resolves a theme token to the computed value `property` takes inside `scope`, so
 * style assertions follow the active color theme instead of pinning literal colors.
 */
export function themeTokenValue(scope: Locator, token: `--${string}`, property: string) {
  return scope.evaluate(
    (element, [name, cssProperty]) => {
      const probe = document.createElement("span");
      probe.style.setProperty(cssProperty, `var(${name})`);
      element.append(probe);
      const value = getComputedStyle(probe).getPropertyValue(cssProperty);
      probe.remove();
      return value;
    },
    [token, property] as const
  );
}
