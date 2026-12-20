import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach } from "vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createEmptyStore,
  queueMutation,
  termKey,
  upsertPlanLocal,
  type LocalPlan,
} from "@/lib/timetable/store";

const { useUserMock, createPlanMock } = vi.hoisted(() => ({
  useUserMock: vi.fn((): { user: { id: string } | null; isLoaded: boolean } => ({
    user: { id: "user_1" },
    isLoaded: true,
  })),
  createPlanMock: vi.fn(),
}));

vi.mock("@clerk/nextjs", () => ({ useUser: useUserMock }));

vi.mock("@/lib/timetable/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/timetable/client")>();
  return {
    ...actual,
    createPlan: (...args: Parameters<typeof actual.createPlan>) => createPlanMock(...args),
  };
});

import {
  TimetablePlannerProvider,
  useTimetablePlanner,
} from "@/components/timetable/planner-provider";

const storageKey = (userId: string) => `timetable:store:v1:${userId}`;

const Consumer = () => {
  const { activePlan, createPlan, addSection, loadState, serverLoad } =
    useTimetablePlanner();
  return (
    <div>
      <span data-testid="plan-name">{activePlan?.name ?? "none"}</span>
      <span data-testid="section-count">
        {activePlan?.payload.sections.length ?? 0}
      </span>
      <span data-testid="load-state">{loadState}</span>
      <span data-testid="server-load">{serverLoad}</span>
      <button
        onClick={() => {
          const plan = createPlan("我的课表");
          if (!plan) return;
          addSection(plan.clientRef, {
            key: "ACCT1000|CHAN|A01",
            courseCode: "ACCT1000",
            prof: "CHAN",
            section: "A01",
            color: "#2563eb",
            schedules: [
              { date: "MON", time: "09:00-10:00", location: "E4" },
            ],
          });
        }}
      >
        add
      </button>
    </div>
  );
};

const DuplicateConsumer = ({
  sourceRef,
  onDuplicate,
}: {
  sourceRef: string;
  onDuplicate?: (copy: LocalPlan | null) => void;
}) => {
  const planner = useTimetablePlanner();
  const { activePlan, duplicatePlan, loadState } = planner;
  return (
    <div>
      <span data-testid="dup-active-name">{activePlan?.name ?? "none"}</span>
      <span data-testid="dup-section-count">{activePlan?.payload.sections.length ?? 0}</span>
      <span data-testid="dup-load-state">{loadState}</span>
      <button
        type="button"
        onClick={() => {
          const copy = duplicatePlan(sourceRef);
          onDuplicate?.(copy);
        }}
      >
        duplicate
      </button>
    </div>
  );
};

const BulkConsumer = () => {
  const { activePlan, createPlan, setPlanSections, serverLoad } = useTimetablePlanner();
  return (
    <div>
      <span data-testid="bulk-count">{activePlan?.payload.sections.length ?? 0}</span>
      <span data-testid="bulk-server-load">{serverLoad}</span>
      <button
        onClick={() => {
          const plan = createPlan("导入");
          if (!plan) return;
          setPlanSections(plan.clientRef, [
            {
              key: "ACCT1000|CHAN|001",
              courseCode: "ACCT1000",
              prof: "CHAN",
              section: "001",
              color: "#2563eb",
              schedules: [{ date: "MON", time: "09:00-10:00", location: "" }],
            },
            {
              key: "GEST1000|LEE|002",
              courseCode: "GEST1000",
              prof: "LEE",
              section: "002",
              color: "#16a34a",
              schedules: [{ date: "SAT", time: "09:00-12:00", location: "" }],
            },
          ]);
        }}
      >
        bulk
      </button>
    </div>
  );
};

afterEach(() => {
  cleanup();
});

describe("TimetablePlannerProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createPlanMock.mockResolvedValue({
      id: 99,
      client_ref: "pending-plan",
      owner_clerk_id: "user_1",
      name: "用户一课表",
      year: 2026,
      sem: 1,
      payload: { schemaVersion: 1, sections: [] },
      schema_version: 1,
      revision: 1,
      share_token: null,
      share_token_created_at: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
    const memory = new Map<string, string>();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => memory.set(key, value),
        removeItem: (key: string) => memory.delete(key),
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(
        () =>
          new Response(JSON.stringify({ plans: [], currentTerm: { year: 2026, sem: 1 } }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
      ),
    );
    useUserMock.mockReturnValue({
      user: { id: "user_1" },
      isLoaded: true,
    });
  });

  it("exposes local planner state through context", async () => {
    render(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("load-state").textContent).toBe("ready");
    });

    expect(screen.getByTestId("plan-name").textContent).toBe("none");
    await waitFor(() => expect(screen.getByTestId("server-load").textContent).toBe("ok"));
    fireEvent.click(screen.getByRole("button", { name: "add" }));
    expect(screen.getByTestId("plan-name").textContent).toBe("我的课表");
    expect(screen.getByTestId("section-count").textContent).toBe("1");
  });

  it("flushes a pending create as soon as the planner unmounts", async () => {
    const { unmount } = render(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("server-load").textContent).toBe("ok"));
    fireEvent.click(screen.getByRole("button", { name: "add" }));
    expect(createPlanMock).not.toHaveBeenCalled();

    unmount();
    await waitFor(() => expect(createPlanMock).toHaveBeenCalled(), { timeout: 200 });
    expect(createPlanMock.mock.calls.at(-1)?.[0]).toMatchObject({
      name: "我的课表",
    });
  });

  it("writes a whole proposal into a new plan", async () => {
    render(
      <TimetablePlannerProvider>
        <BulkConsumer />
      </TimetablePlannerProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("bulk-server-load").textContent).toBe("ok"));
    fireEvent.click(screen.getByText("bulk"));
    expect(screen.getByTestId("bulk-count").textContent).toBe("2");
    const saved = JSON.parse(window.localStorage.getItem(storageKey("user_1")) ?? "{}");
    expect(saved.outbox.length).toBeGreaterThan(0);
  });

  it("duplicates the active plan with sections and queues a single create", async () => {
    const sourceRef = "source-plan";
    const section = {
      key: "ACCT1000|CHAN|A01",
      courseCode: "ACCT1000",
      prof: "CHAN",
      section: "A01",
      color: "#2563eb",
      schedules: [{ date: "MON" as const, time: "09:00-10:00", location: "E4" }],
    };
    const sourcePlan: LocalPlan = {
      clientRef: sourceRef,
      name: "我的课表",
      year: 2026,
      sem: 1,
      payload: { schemaVersion: 1, sections: [section] },
      revision: 3,
      syncState: "idle",
      serverId: 7,
    };
    const seeded = {
      ...createEmptyStore(),
      currentTerm: { year: 2026, sem: 1 },
      plans: { [sourceRef]: sourcePlan },
      activePlanByTerm: { [termKey(2026, 1)]: sourceRef },
    };
    window.localStorage.setItem(storageKey("user_1"), JSON.stringify(seeded));

    let copiedRef: string | undefined;
    render(
      <TimetablePlannerProvider>
        <DuplicateConsumer
          sourceRef={sourceRef}
          onDuplicate={(copy) => {
            if (copy) copiedRef = copy.clientRef;
          }}
        />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("dup-load-state").textContent).toBe("ready");
    });

    fireEvent.click(screen.getByRole("button", { name: "duplicate" }));

    expect(screen.getByTestId("dup-active-name").textContent).toBe("我的课表 (copy)");
    expect(screen.getByTestId("dup-section-count").textContent).toBe("1");
    expect(copiedRef).toBeTruthy();
    expect(copiedRef).not.toBe(sourceRef);

    const saved = JSON.parse(window.localStorage.getItem(storageKey("user_1")) ?? "{}");
    expect(saved.plans[sourceRef].payload.sections).toHaveLength(1);
    expect(saved.plans[sourceRef].revision).toBe(3);
    expect(saved.plans[copiedRef!].serverId).toBeUndefined();
    expect(saved.plans[copiedRef!].revision).toBe(0);
    expect(saved.outbox).toHaveLength(1);
    expect(saved.outbox[0]).toMatchObject({ type: "create_plan", clientRef: copiedRef });

    await waitFor(() =>
      expect(createPlanMock).toHaveBeenCalledWith(
        expect.objectContaining({
          clientRef: copiedRef,
          name: "我的课表 (copy)",
          year: 2026,
          sem: 1,
          payload: { schemaVersion: 1, sections: [section] },
        }),
      ),
    );
    await waitFor(() => {
      const afterSync = JSON.parse(window.localStorage.getItem(storageKey("user_1")) ?? "{}");
      expect(afterSync.outbox).toHaveLength(0);
    });
  });

  it("picks the next copy name when a copy already exists", async () => {
    const sourceRef = "source-plan";
    const copyRef = "copy-plan";
    const sourcePlan: LocalPlan = {
      clientRef: sourceRef,
      name: "我的课表",
      year: 2026,
      sem: 1,
      payload: { schemaVersion: 1, sections: [] },
      revision: 1,
      syncState: "idle",
    };
    const existingCopy: LocalPlan = {
      clientRef: copyRef,
      name: "我的课表 (copy)",
      year: 2026,
      sem: 1,
      payload: { schemaVersion: 1, sections: [] },
      revision: 1,
      syncState: "idle",
    };
    window.localStorage.setItem(
      storageKey("user_1"),
      JSON.stringify({
        ...createEmptyStore(),
        currentTerm: { year: 2026, sem: 1 },
        plans: { [sourceRef]: sourcePlan, [copyRef]: existingCopy },
        activePlanByTerm: { [termKey(2026, 1)]: sourceRef },
      }),
    );

    render(
      <TimetablePlannerProvider>
        <DuplicateConsumer sourceRef={sourceRef} />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("dup-load-state").textContent).toBe("ready");
    });
    fireEvent.click(screen.getByRole("button", { name: "duplicate" }));
    expect(screen.getByTestId("dup-active-name").textContent).toBe("我的课表 (copy 2)");
  });

  it("is loading until the user's store is read, then ready with serverLoad ok", async () => {
    useUserMock.mockReturnValue({ user: { id: "user_1" }, isLoaded: false });

    const { rerender } = render(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    expect(screen.getByTestId("load-state").textContent).toBe("loading");

    useUserMock.mockReturnValue({ user: { id: "user_1" }, isLoaded: true });
    rerender(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("load-state").textContent).toBe("ready");
      expect(screen.getByTestId("server-load").textContent).toBe("ok");
    });
  });

  it("reports serverLoad failed but keeps the local plan when listing plans fails", async () => {
    const clientRef = "plan-local-1";
    const store = {
      ...upsertPlanLocal(createEmptyStore(), {
        clientRef,
        name: "本地课表",
        year: 2026,
        sem: 1,
        payload: { schemaVersion: 1, sections: [] },
        revision: 0,
        syncState: "idle",
      }),
      currentTerm: { year: 2026, sem: 1 },
    };
    window.localStorage.setItem(storageKey("user_1"), JSON.stringify(store));

    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("network down")),
    );

    render(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("load-state").textContent).toBe("ready");
      expect(screen.getByTestId("server-load").textContent).toBe("failed");
      expect(screen.getByTestId("plan-name").textContent).toBe("本地课表");
    });
  });

  it("clears the previous user's plans on sign-out", async () => {
    const clientRef = "plan-user-1";
    const store = upsertPlanLocal(createEmptyStore(), {
      clientRef,
      name: "用户一课表",
      year: 2026,
      sem: 1,
      payload: { schemaVersion: 1, sections: [] },
      revision: 0,
      syncState: "idle",
    });
    window.localStorage.setItem(storageKey("user_1"), JSON.stringify(store));

    const { rerender } = render(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("plan-name").textContent).toBe("用户一课表");
    });

    useUserMock.mockReturnValue({ user: null, isLoaded: true });
    rerender(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("plan-name").textContent).toBe("none");
      expect(screen.getByTestId("load-state").textContent).toBe("signed_out");
      expect(screen.getByTestId("server-load").textContent).toBe("pending");
    });

    const persisted = window.localStorage.getItem(storageKey("user_1"));
    expect(persisted).toBeTruthy();
    expect(JSON.parse(persisted!).plans[clientRef].name).toBe("用户一课表");
  });

  it("shows only the new user's plans after an account switch", async () => {
    const user1Ref = "plan-user-1";
    const user1Store = upsertPlanLocal(createEmptyStore(), {
      clientRef: user1Ref,
      name: "用户一课表",
      year: 2026,
      sem: 1,
      payload: { schemaVersion: 1, sections: [] },
      revision: 0,
      syncState: "idle",
    });
    window.localStorage.setItem(storageKey("user_1"), JSON.stringify(user1Store));

    const user2Ref = "plan-user-2";
    const user2Store = upsertPlanLocal(createEmptyStore(), {
      clientRef: user2Ref,
      name: "用户二课表",
      year: 2026,
      sem: 1,
      payload: { schemaVersion: 1, sections: [] },
      revision: 0,
      syncState: "idle",
    });
    window.localStorage.setItem(storageKey("user_2"), JSON.stringify(user2Store));

    const { rerender } = render(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("plan-name").textContent).toBe("用户一课表");
    });

    const user1Before = window.localStorage.getItem(storageKey("user_1"));

    useUserMock.mockReturnValue({ user: { id: "user_2" }, isLoaded: true });
    rerender(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("plan-name").textContent).toBe("用户二课表");
      expect(screen.getByTestId("load-state").textContent).toBe("ready");
    });

    expect(window.localStorage.getItem(storageKey("user_1"))).toBe(user1Before);
    expect(JSON.parse(user1Before!).plans[user1Ref].name).toBe("用户一课表");
  });

  it("does not persist the previous user's outbox flush after an account switch", async () => {
    vi.useFakeTimers();

    try {
      window.localStorage.setItem(
        storageKey("user_2"),
        JSON.stringify(
          upsertPlanLocal(createEmptyStore(), {
            clientRef: "plan-user-2",
            name: "用户二课表",
            year: 2026,
            sem: 1,
            payload: { schemaVersion: 1, sections: [] },
            revision: 0,
            syncState: "idle",
          }),
        ),
      );

      const { rerender } = render(
        <TimetablePlannerProvider>
          <Consumer />
        </TimetablePlannerProvider>,
      );

      await vi.waitFor(() => {
        expect(screen.getByTestId("load-state").textContent).toBe("ready");
      });

      // RTL waitFor's 0ms timer only advances under fake timers when `jest` exists.
      vi.stubGlobal("jest", vi);
      await waitFor(() => expect(screen.getByTestId("server-load").textContent).toBe("ok"));
      fireEvent.click(screen.getByRole("button", { name: "add" }));
      expect(screen.getByTestId("plan-name").textContent).toBe("我的课表");

      await vi.advanceTimersByTimeAsync(800);

      useUserMock.mockReturnValue({ user: { id: "user_2" }, isLoaded: true });
      rerender(
        <TimetablePlannerProvider>
          <Consumer />
        </TimetablePlannerProvider>,
      );

      await vi.advanceTimersByTimeAsync(100);

      await vi.waitFor(() => {
        expect(screen.getByTestId("plan-name").textContent).toBe("用户二课表");
      });

      const user2Raw = window.localStorage.getItem(storageKey("user_2"));
      expect(user2Raw).toBeTruthy();
      const user2Parsed = JSON.parse(user2Raw!);
      expect(user2Parsed.plans["plan-user-2"]?.name).toBe("用户二课表");
      expect(
        Object.values(user2Parsed.plans as Record<string, { name?: string }>).some(
          (plan) => plan.name === "我的课表",
        ),
      ).toBe(false);
    } finally {
      delete (globalThis as { jest?: unknown }).jest;
      vi.useRealTimers();
    }
  });

  it("selects the plan for the term the server reports", async () => {
    const oldPlan = {
      clientRef: "old-term",
      serverId: 1,
      name: "Semester 1",
      year: 2026,
      sem: 1,
      payload: { schemaVersion: 1 as const, sections: [] },
      revision: 1,
      syncState: "idle" as const,
    };
    window.localStorage.setItem(
      storageKey("user_1"),
      JSON.stringify(upsertPlanLocal(createEmptyStore(), oldPlan)),
    );
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          plans: [
            {
              id: 2,
              client_ref: "new-term",
              owner_clerk_id: "user_1",
              name: "Semester 2",
              year: 2026,
              sem: 2,
              payload: { schemaVersion: 1, sections: [] },
              schema_version: 1,
              revision: 1,
              share_token: null,
              share_token_created_at: null,
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            },
          ],
          currentTerm: { year: 2026, sem: 2 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("plan-name").textContent).toBe("Semester 2"));
    expect(String(fetchMock.mock.calls[0][0])).toBe("/api/timetable/plans");
  });

  it("does not fall back to a plan from another term", async () => {
    const oldPlan = {
      clientRef: "old-term",
      serverId: 1,
      name: "Semester 1",
      year: 2026,
      sem: 1,
      payload: { schemaVersion: 1 as const, sections: [] },
      revision: 1,
      syncState: "idle" as const,
    };
    window.localStorage.setItem(
      storageKey("user_1"),
      JSON.stringify(upsertPlanLocal(createEmptyStore(), oldPlan)),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ plans: [], currentTerm: { year: 2026, sem: 2 } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    render(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("server-load").textContent).toBe("ok"));
    expect(screen.getByTestId("plan-name").textContent).toBe("none");
  });

  it("loads the server term after an offline first visit", async () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Response(
          JSON.stringify({
            plans: [
              {
                id: 2,
                client_ref: "new-term",
                owner_clerk_id: "user_1",
                name: "Semester 2",
                year: 2026,
                sem: 2,
                payload: { schemaVersion: 1, sections: [] },
                schema_version: 1,
                revision: 1,
                share_token: null,
                share_token_created_at: null,
                created_at: "2026-12-01T00:00:00Z",
                updated_at: "2026-12-01T00:00:00Z",
              },
            ],
            currentTerm: { year: 2026, sem: 2 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);

    try {
      render(
        <TimetablePlannerProvider>
          <Consumer />
        </TimetablePlannerProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("server-load").textContent).toBe("failed");
        expect(screen.getByTestId("load-state").textContent).not.toBe("loading");
      });

      onLine.mockReturnValue(true);
      window.dispatchEvent(new Event("online"));

      await waitFor(() => {
        expect(screen.getByTestId("plan-name").textContent).toBe("Semester 2");
      });
      expect(String(fetchMock.mock.calls[0][0])).toBe("/api/timetable/plans");
    } finally {
      onLine.mockRestore();
    }
  });

  it("keeps the server term when a queued create resolves after listPlans", async () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const localRef = "local-offline-plan";
    const serverTerm = { year: 2026, sem: 2 };
    const stored = queueMutation(
      upsertPlanLocal(createEmptyStore(), {
        clientRef: localRef,
        name: "离线课表",
        year: 2025,
        sem: 1,
        payload: { schemaVersion: 1, sections: [] },
        revision: 0,
        syncState: "offline",
      }),
      { type: "create_plan", clientRef: localRef, baseRevision: 0 },
    );
    expect(stored.currentTerm).toBeUndefined();
    expect(stored.outbox.map((mutation) => mutation.type)).toEqual(["create_plan"]);
    window.localStorage.setItem(storageKey("user_1"), JSON.stringify(stored));

    const serverPlan = {
      id: 2,
      client_ref: "server-term",
      owner_clerk_id: "user_1",
      name: "Semester 2",
      year: serverTerm.year,
      sem: serverTerm.sem,
      payload: { schemaVersion: 1, sections: [] },
      schema_version: 1,
      revision: 1,
      share_token: null,
      share_token_created_at: null,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };
    const plansResponse = () =>
      new Response(JSON.stringify({ plans: [serverPlan], currentTerm: serverTerm }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    const queuedCreate = {
      ...serverPlan,
      id: 99,
      client_ref: localRef,
      name: "离线课表",
      year: 2025,
      sem: 1,
    };

    let plansGetStarted = false;
    let resolvePlansGet: (response: Response) => void = () => {};
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const method = (init?.method ?? "GET").toUpperCase();
      if (String(input) === "/api/timetable/plans" && method === "GET") {
        plansGetStarted = true;
        return new Promise<Response>((resolve) => {
          resolvePlansGet = resolve;
        });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    let resolveCreatePlan: (plan: typeof serverPlan) => void = () => {};
    createPlanMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreatePlan = resolve;
        }),
    );

    try {
      render(
        <TimetablePlannerProvider>
          <Consumer />
        </TimetablePlannerProvider>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("server-load").textContent).toBe("failed");
      });
      expect(fetchMock).not.toHaveBeenCalled();

      onLine.mockReturnValue(true);
      window.dispatchEvent(new Event("online"));

      await waitFor(() => expect(createPlanMock).toHaveBeenCalled());

      // Overlap: fulfill listPlans before the queued create, so a stale flush
      // snapshot would drop the server term. No overlap: release the create
      // first, then fulfill the GET that starts after the flush.
      if (plansGetStarted) {
        resolvePlansGet(plansResponse());
        await new Promise((resolve) => setTimeout(resolve, 0));
        resolveCreatePlan(queuedCreate);
        await new Promise((resolve) => setTimeout(resolve, 0));
      } else {
        resolveCreatePlan(queuedCreate);
        await waitFor(() => expect(plansGetStarted).toBe(true));
        resolvePlansGet(plansResponse());
      }

      await waitFor(() => {
        expect(screen.getByTestId("plan-name").textContent).toBe("Semester 2");
        expect(screen.getByTestId("server-load").textContent).toBe("ok");
        const persisted = JSON.parse(window.localStorage.getItem(storageKey("user_1"))!);
        expect(persisted.currentTerm).toEqual(serverTerm);
      });
      expect(String(fetchMock.mock.calls[0][0])).toBe("/api/timetable/plans");
    } finally {
      onLine.mockRestore();
    }
  });

  it("uses the current-term plan when the active pointer names another term", async () => {
    const oldPlan = {
      clientRef: "old-term",
      serverId: 1,
      name: "Semester 1",
      year: 2026,
      sem: 1,
      payload: { schemaVersion: 1 as const, sections: [] },
      revision: 1,
      syncState: "idle" as const,
    };
    const currentPlan = {
      clientRef: "current-term",
      serverId: 2,
      name: "Semester 2",
      year: 2026,
      sem: 2,
      payload: { schemaVersion: 1 as const, sections: [] },
      revision: 1,
      syncState: "idle" as const,
    };
    const store = {
      ...upsertPlanLocal(upsertPlanLocal(createEmptyStore(), oldPlan, false), currentPlan, false),
      currentTerm: { year: 2026, sem: 2 },
      activePlanByTerm: { "2026:2": "old-term" },
    };
    window.localStorage.setItem(storageKey("user_1"), JSON.stringify(store));
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ plans: [], currentTerm: { year: 2026, sem: 2 } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    render(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("server-load").textContent).toBe("ok");
      expect(screen.getByTestId("plan-name").textContent).toBe("Semester 2");
    });
  });

  it("keeps the server term and plan stored while an outbox flush is in flight", async () => {
    const localRef = "local-offline-plan";
    const cachedTerm = { year: 2025, sem: 1 };
    const serverTerm = { year: 2026, sem: 2 };
    const stored = queueMutation(
      {
        ...upsertPlanLocal(createEmptyStore(), {
          clientRef: localRef,
          name: "离线课表",
          year: cachedTerm.year,
          sem: cachedTerm.sem,
          payload: { schemaVersion: 1, sections: [] },
          revision: 0,
          syncState: "offline",
        }),
        currentTerm: cachedTerm,
      },
      { type: "create_plan", clientRef: localRef, baseRevision: 0 },
    );
    window.localStorage.setItem(storageKey("user_1"), JSON.stringify(stored));

    const serverPlan = {
      id: 2,
      client_ref: "server-term",
      owner_clerk_id: "user_1",
      name: "Semester 2",
      year: serverTerm.year,
      sem: serverTerm.sem,
      payload: { schemaVersion: 1, sections: [] },
      schema_version: 1,
      revision: 1,
      share_token: null,
      share_token_created_at: null,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };
    const plansResponse = () =>
      new Response(JSON.stringify({ plans: [serverPlan], currentTerm: serverTerm }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });

    let resolvePlansGet: (response: Response) => void = () => {};
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const method = (init?.method ?? "GET").toUpperCase();
      if (String(input) === "/api/timetable/plans" && method === "GET") {
        return new Promise<Response>((resolve) => {
          resolvePlansGet = resolve;
        });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    let resolveCreatePlan: (plan: typeof serverPlan) => void = () => {};
    createPlanMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreatePlan = resolve;
        }),
    );

    render(
      <TimetablePlannerProvider>
        <Consumer />
      </TimetablePlannerProvider>,
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    window.dispatchEvent(new Event("online"));
    await waitFor(() => expect(createPlanMock).toHaveBeenCalled());

    resolvePlansGet(plansResponse());
    await waitFor(() => {
      const persisted = JSON.parse(window.localStorage.getItem(storageKey("user_1"))!);
      expect(persisted.currentTerm).toEqual(serverTerm);
      expect(persisted.plans[serverPlan.client_ref].name).toBe("Semester 2");
    });

    resolveCreatePlan({
      ...serverPlan,
      id: 99,
      client_ref: localRef,
      name: "离线课表",
      year: cachedTerm.year,
      sem: cachedTerm.sem,
    });

    await waitFor(() => {
      const persisted = JSON.parse(window.localStorage.getItem(storageKey("user_1"))!);
      expect(persisted.currentTerm).toEqual(serverTerm);
      expect(persisted.plans[serverPlan.client_ref].name).toBe("Semester 2");
      expect(persisted.plans[localRef].name).toBe("离线课表");
    });
    expect(screen.getByTestId("plan-name").textContent).toBe("Semester 2");
  });
});
