import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderOptions } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PropsWithChildren, ReactElement } from "react";
import { MemoryRouter } from "react-router";
import { onTestFinished } from "vitest";

interface TestProviderOptions {
  route?: string | null;
  queryClient?: QueryClient;
}

type TestRenderOptions = Omit<RenderOptions, "wrapper"> & TestProviderOptions;

export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: 60_000,
        gcTime: Infinity,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      mutations: {
        retry: false,
        gcTime: Infinity,
      },
    },
  });
}

export function createTestWrapper({
  route = "/",
  queryClient = createTestQueryClient(),
}: TestProviderOptions = {}) {
  onTestFinished(() => {
    queryClient.clear();
  });

  function TestProviders({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={queryClient}>
        {route === null ? (
          children
        ) : (
          <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter>
        )}
      </QueryClientProvider>
    );
  }

  return {
    queryClient,
    wrapper: TestProviders,
  };
}

export function renderWithProviders(
  ui: ReactElement,
  { route = "/", queryClient, ...renderOptions }: TestRenderOptions = {},
) {
  const { wrapper, queryClient: client } = createTestWrapper({
    route,
    queryClient,
  });

  const user = userEvent.setup();

  return {
    ...render(ui, {
      ...renderOptions,
      wrapper,
    }),
    queryClient: client,
    user,
  };
}
