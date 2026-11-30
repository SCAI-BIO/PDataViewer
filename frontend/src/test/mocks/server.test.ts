import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { api } from "@/lib/api/client";

import { server } from "./server";

describe("MSW server", () => {
  it("intercepts API requests", async () => {
    server.use(
      http.get("http://pdataviewer.example.test/api/cohorts/", () =>
        HttpResponse.json(["Study A", "Study B"]),
      ),
    );

    const cohorts = await api.get<string[]>("/cohorts/");

    expect(cohorts).toEqual(["Study A", "Study B"]);
  });
});
