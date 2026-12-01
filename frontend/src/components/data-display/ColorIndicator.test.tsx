// @vitest-environment jsdom

import { render } from "@testing-library/react";
import { expect, it } from "vitest";

import { ColorIndicator } from "./ColorIndicator";

it("renders a decorative circular color indicator by default", () => {
  const { container } = render(
    <ColorIndicator color="#2563eb" className="custom-class" />,
  );

  const indicator = container.firstElementChild;

  expect(indicator).toHaveAttribute("aria-hidden", "true");
  expect(indicator).toHaveClass("rounded-full", "custom-class");
  expect(indicator).toHaveStyle({
    backgroundColor: "rgb(37, 99, 235)",
  });
});

it("supports square indicators", () => {
  const { container } = render(
    <ColorIndicator color="#2563eb" shape="square" />,
  );

  expect(container.firstElementChild).toHaveClass("rounded-sm");
  expect(container.firstElementChild).not.toHaveClass("rounded-full");
});

it.each([undefined, null, ""])(
  "renders nothing when the color is %s",
  (color) => {
    const { container } = render(<ColorIndicator color={color} />);

    expect(container).toBeEmptyDOMElement();
  },
);
