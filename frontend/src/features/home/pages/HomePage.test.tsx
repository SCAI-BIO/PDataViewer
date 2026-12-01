// @vitest-environment jsdom

import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";

import { TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { renderWithProviders } from "@/test/render";

import { HomePage } from "./HomePage";

const PUBLICATION_URL = "https://doi.org/10.1038/s41598-025-06447-2";

function setup() {
  return renderWithProviders(<HomePage />);
}

function getStatistics() {
  return screen.getByRole("region", {
    name: "PDataViewer at a glance",
  });
}

it("renders the introduction, publication and feature navigation", async () => {
  setup();

  expect(
    screen.getByRole("heading", {
      name: "Explore Parkinson's disease cohort data",
      level: 1,
    }),
  ).toBeInTheDocument();

  expect(
    screen.getByRole("link", { name: "Find matching cohorts" }),
  ).toHaveAttribute("href", "/study-picker");

  expect(screen.getByRole("link", { name: "Browse cohorts" })).toHaveAttribute(
    "href",
    "/cohorts",
  );

  const publication = screen.getByRole("link", {
    name: /Read publication/,
  });

  expect(publication).toHaveAttribute("href", PUBLICATION_URL);
  expect(publication).toHaveAttribute("target", "_blank");
  expect(publication).toHaveAttribute("rel", "noopener noreferrer");

  const features = [
    { title: "Cohorts", path: "/cohorts" },
    { title: "Biomarkers", path: "/biomarkers" },
    { title: "Study Picker", path: "/study-picker" },
    { title: "Longitudinal Follow-ups", path: "/longitudinal" },
    { title: "Variable Mappings", path: "/mappings" },
    { title: "Race Distribution", path: "/races" },
  ];

  for (const { title, path } of features) {
    const section = screen.getByRole("region", { name: title });

    expect(
      within(section).getByRole("link", {
        name: `Explore ${title}`,
      }),
    ).toHaveAttribute("href", path);

    const image = within(section).getByRole("img");

    expect(image).toHaveAttribute("src", `/home${path}.svg`);
    expect(image).toHaveAccessibleName(/\S/);
  }

  await waitFor(() => {
    expect(getStatistics()).toHaveAttribute("aria-busy", "false");
  });
});

it("loads and displays homepage statistics", async () => {
  setup();

  const statistics = getStatistics();

  expect(statistics).toHaveAttribute("aria-busy", "true");

  expect(
    within(statistics).getByText("Loading statistics..."),
  ).toBeInTheDocument();

  expect(within(statistics).getAllByLabelText("Loading")).toHaveLength(4);

  await waitFor(() => {
    expect(statistics).toHaveAttribute("aria-busy", "false");
  });

  expect(
    within(statistics)
      .getAllByRole("term")
      .map((term) => term.textContent),
  ).toEqual([
    "Cohorts",
    "Participants",
    "Variables Mapped",
    "Compared Modalities",
  ]);

  expect(
    within(statistics)
      .getAllByRole("definition")
      .map((definition) => definition.textContent),
  ).toEqual(["2", "150", "2", "2"]);

  expect(
    within(statistics).queryByText("Loading statistics..."),
  ).not.toBeInTheDocument();

  expect(
    within(statistics).queryByLabelText("Unavailable"),
  ).not.toBeInTheDocument();
});

it("preserves successful statistics when a request fails", async () => {
  server.use(
    http.get(`${TEST_API_URL}/cohorts/metadata`, () =>
      HttpResponse.json({ detail: "Metadata unavailable" }, { status: 503 }),
    ),
  );

  setup();

  const statistics = getStatistics();

  await waitFor(() => {
    expect(statistics).toHaveAttribute("aria-busy", "false");
  });

  expect(
    within(statistics).getByText(
      "Some statistics are temporarily unavailable. Figures that were retrieved are still displayed.",
    ),
  ).toBeInTheDocument();

  expect(within(statistics).getByLabelText("Unavailable")).toHaveTextContent(
    "—",
  );

  expect(
    within(statistics)
      .getAllByRole("definition")
      .map((definition) => definition.textContent),
  ).toEqual(["2", "—", "2", "2"]);

  expect(
    screen.getByRole("link", { name: "Find matching cohorts" }),
  ).toBeEnabled();
});

it("reports clipboard failures and allows copying the citation again", async () => {
  const { user } = setup();

  const writeText = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockResolvedValue(undefined)
    .mockRejectedValueOnce(new Error("Clipboard unavailable"));

  const copyButton = screen.getByRole("button", {
    name: "Copy citation",
  });

  await user.click(copyButton);

  expect(
    await screen.findByText(
      "Could not copy the citation. Please select and copy it manually.",
    ),
  ).toBeInTheDocument();

  expect(copyButton).toHaveAccessibleName("Copy citation");

  await user.click(copyButton);

  expect(
    await screen.findByRole("button", { name: "Copied" }),
  ).toBeInTheDocument();

  expect(screen.getByText("Citation copied to clipboard.")).toBeInTheDocument();

  expect(writeText).toHaveBeenCalledTimes(2);

  expect(writeText).toHaveBeenLastCalledWith(
    "Salimi, Y., Adams, T., Ay, M. C., Balabin, H., Jacobs, M., " +
      "& Hofmann-Apitius, M. (2025). Evaluating language model embeddings " +
      "for Parkinson's disease cohort harmonization using a novel manually " +
      "curated variable mapping schema. Scientific Reports, 15(1), 20210. " +
      PUBLICATION_URL,
  );

  await waitFor(() => {
    expect(getStatistics()).toHaveAttribute("aria-busy", "false");
  });
});
