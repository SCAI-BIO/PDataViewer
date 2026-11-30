// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { useIsMobile } from "./useIsMobile";

const MOBILE_QUERY = "(max-width: 639px)";

function setup(initialMatches = false) {
  const media = Object.assign(new EventTarget(), {
    matches: initialMatches,
    media: MOBILE_QUERY,
  });

  const addListener = vi.spyOn(media, "addEventListener");
  const removeListener = vi.spyOn(media, "removeEventListener");

  const matchMedia = vi.fn<(query: string) => typeof media>(() => media);

  vi.stubGlobal("matchMedia", matchMedia);

  return {
    matchMedia,
    addListener,
    removeListener,
    setMatches: (matches: boolean) => {
      media.matches = matches;
      media.dispatchEvent(new Event("change"));
    },
  };
}

function MobileProbe() {
  return useIsMobile() ? "mobile" : "desktop";
}

it.each([false, true])(
  "returns the initial media query state: %s",
  (matches) => {
    const { matchMedia } = setup(matches);
    const { result } = renderHook(useIsMobile);

    expect(result.current).toBe(matches);
    expect(matchMedia).toHaveBeenCalledWith(MOBILE_QUERY);
  },
);

it("responds to media query changes and removes its subscription", () => {
  const { addListener, removeListener, setMatches } = setup();
  const { result, unmount } = renderHook(useIsMobile);

  expect(addListener).toHaveBeenCalledExactlyOnceWith(
    "change",
    expect.any(Function),
  );

  const listener = addListener.mock.calls[0][1];

  act(() => setMatches(true));
  expect(result.current).toBe(true);

  act(() => setMatches(false));
  expect(result.current).toBe(false);

  unmount();

  expect(removeListener).toHaveBeenCalledExactlyOnceWith("change", listener);
});

it("uses the desktop fallback during server-side rendering", () => {
  const { matchMedia } = setup(true);

  expect(renderToString(createElement(MobileProbe))).toContain("desktop");
  expect(matchMedia).not.toHaveBeenCalled();
});
