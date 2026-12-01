// @vitest-environment jsdom

import { render, renderHook, screen } from "@testing-library/react";
import type { EChartsCoreOption, EChartsType } from "echarts/core";
import { expect, it, vi } from "vitest";

import { useECharts } from "./useECharts";

type ChartDouble = ReturnType<typeof createChart>;

const initChart = vi.hoisted(() => vi.fn<() => ChartDouble>());

vi.mock("echarts/core", () => ({
  init: initChart,
}));

const INITIAL_OPTIONS: EChartsCoreOption = { series: [] };
const UPDATED_OPTIONS: EChartsCoreOption = {
  title: { text: "Updated chart" },
};

function createChart() {
  return {
    setOption: vi.fn<EChartsType["setOption"]>(),
    resize: vi.fn<EChartsType["resize"]>(),
    isDisposed: vi.fn<EChartsType["isDisposed"]>(() => false),
    dispose: vi.fn<EChartsType["dispose"]>(),
  };
}

function setup() {
  const chart = createChart();

  initChart.mockReset().mockReturnValue(chart);

  const observe = vi.fn<ResizeObserver["observe"]>();
  const disconnect = vi.fn<ResizeObserver["disconnect"]>();

  let notify: (() => void) | undefined;

  class MockResizeObserver implements ResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      notify = () => callback([], this);
    }

    observe = observe;
    disconnect = disconnect;
    unobserve = vi.fn<ResizeObserver["unobserve"]>();
  }

  vi.stubGlobal("ResizeObserver", MockResizeObserver);

  return {
    chart,
    observe,
    disconnect,
    notifyResize: () => {
      if (!notify) {
        throw new Error("ResizeObserver has not been initialized");
      }

      notify();
    },
  };
}

interface ChartProbeProps {
  options: EChartsCoreOption;
  enabled?: boolean;
}

function ChartProbe({ options, enabled }: ChartProbeProps) {
  const { containerRef } = useECharts(options, { enabled });

  return <div ref={containerRef} data-testid="chart" />;
}

it("does not initialize without a container", () => {
  setup();

  const { result } = renderHook(() => useECharts(INITIAL_OPTIONS));

  expect(result.current.chartRef.current).toBeNull();
  expect(initChart).not.toHaveBeenCalled();
});

it("initializes, updates, disables and recreates the chart", () => {
  const { chart, observe, disconnect } = setup();

  const { rerender, unmount } = render(
    <ChartProbe options={INITIAL_OPTIONS} enabled={false} />,
  );

  expect(initChart).not.toHaveBeenCalled();

  rerender(<ChartProbe options={INITIAL_OPTIONS} enabled />);

  const container = screen.getByTestId("chart");

  expect(initChart).toHaveBeenCalledExactlyOnceWith(container, undefined, {
    renderer: "svg",
  });

  expect(observe).toHaveBeenCalledExactlyOnceWith(container);

  expect(chart.setOption).toHaveBeenCalledExactlyOnceWith(INITIAL_OPTIONS, {
    notMerge: true,
  });

  rerender(<ChartProbe options={UPDATED_OPTIONS} enabled />);

  expect(initChart).toHaveBeenCalledTimes(1);
  expect(chart.setOption).toHaveBeenCalledTimes(2);
  expect(chart.setOption).toHaveBeenLastCalledWith(UPDATED_OPTIONS, {
    notMerge: true,
  });

  rerender(<ChartProbe options={UPDATED_OPTIONS} enabled={false} />);

  expect(chart.dispose).toHaveBeenCalledTimes(1);
  expect(disconnect).toHaveBeenCalledTimes(1);

  const replacement = createChart();
  initChart.mockReturnValue(replacement);

  rerender(<ChartProbe options={UPDATED_OPTIONS} enabled />);

  expect(initChart).toHaveBeenCalledTimes(2);
  expect(replacement.setOption).toHaveBeenCalledExactlyOnceWith(
    UPDATED_OPTIONS,
    { notMerge: true },
  );

  unmount();

  expect(replacement.dispose).toHaveBeenCalledTimes(1);
  expect(chart.dispose).toHaveBeenCalledTimes(1);
  expect(disconnect).toHaveBeenCalledTimes(2);
});

it("batches resize events and cancels pending work on unmount", () => {
  vi.useFakeTimers();

  const cancel = vi.spyOn(globalThis, "cancelAnimationFrame");
  const { chart, disconnect, notifyResize } = setup();

  const { unmount } = render(<ChartProbe options={INITIAL_OPTIONS} />);

  notifyResize();
  notifyResize();

  expect(cancel).toHaveBeenCalledTimes(1);
  expect(chart.resize).not.toHaveBeenCalled();

  vi.advanceTimersToNextFrame();

  expect(chart.resize).toHaveBeenCalledTimes(1);

  // Disposed charts must not be resized.
  chart.isDisposed.mockReturnValue(true);

  notifyResize();
  vi.advanceTimersToNextFrame();

  expect(chart.resize).toHaveBeenCalledTimes(1);

  // Pending resize work must be cancelled during cleanup.
  chart.isDisposed.mockReturnValue(false);

  notifyResize();
  unmount();

  expect(cancel).toHaveBeenCalledTimes(2);
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(chart.dispose).toHaveBeenCalledTimes(1);

  vi.advanceTimersByTime(32);

  expect(chart.resize).toHaveBeenCalledTimes(1);
});
