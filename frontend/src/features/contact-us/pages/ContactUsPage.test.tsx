// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";

import { teamMembers } from "../data";
import { ContactUsPage } from "./ContactUsPage";

it("renders all team members with their profile information", () => {
  render(<ContactUsPage />);

  expect(
    screen.getByRole("heading", {
      name: "Meet the Team",
      level: 1,
    }),
  ).toBeInTheDocument();

  const team = screen.getByRole("region", {
    name: "PDataViewer team",
  });

  const cards = within(team).getAllByRole("article");

  expect(cards).toHaveLength(teamMembers.length);

  for (const [index, member] of teamMembers.entries()) {
    const card = within(cards[index]);

    const heading = card.getByRole("heading", {
      name: member.name,
      level: 2,
    });

    expect(heading.nextElementSibling?.textContent ?? "").toBe(member.role);

    expect(
      card.getByRole("img", {
        name: `Portrait of ${member.name}`,
      }),
    ).toHaveAttribute("src", member.image);
  }
});

it("expands and collapses individual biographies independently", async () => {
  const user = userEvent.setup();

  render(<ContactUsPage />);

  const [first, second] = screen.getAllByRole("article");

  const summary = within(first).getByText("Biography");
  const details = summary.closest("details");

  const otherDetails = within(second).getByText("Biography").closest("details");

  expect(details).not.toHaveAttribute("open");
  expect(otherDetails).not.toHaveAttribute("open");

  await user.click(summary);

  expect(details).toHaveAttribute("open");

  expect(within(first).getByText(teamMembers[0].bio)).toBeVisible();

  expect(otherDetails).not.toHaveAttribute("open");

  await user.click(summary);

  expect(details).not.toHaveAttribute("open");
});

it("renders accessible contact and social links with appropriate navigation attributes", () => {
  render(<ContactUsPage />);

  expect(screen.getAllByRole("link")).toHaveLength(
    teamMembers.flatMap((member) => member.links).length,
  );

  for (const member of teamMembers) {
    for (const socialLink of member.links) {
      const isEmail = socialLink.icon === "email";

      const link = screen.getByRole("link", {
        name: `${socialLink.label} for ${member.name}${isEmail ? "" : " (opens in a new tab)"}`,
      });

      expect(link).toHaveAttribute("href", socialLink.href);
      expect(link).toHaveAttribute("title", socialLink.label);

      expect(link.getAttribute("target")).toBe(isEmail ? null : "_blank");

      expect(link.getAttribute("rel")).toBe(
        isEmail ? null : "noopener noreferrer",
      );
    }
  }
});
