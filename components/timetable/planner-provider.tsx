"use client";

import { useUser } from "@clerk/nextjs";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  createPlan as createPlanApi,
  deletePlan as deletePlanApi,
  listPlans,
  TimetableApiError,
  updatePlan as updatePlanApi,
  type PlanTerm,
  type ServerPlan,
} from "@/lib/timetable/client";
import {
  applyAddSection,
  applyRemoveSection,
  applyReplaceSection,
  applySetSections,
  coalesceOutbox,
  createEmptyStore,
  duplicatePlanCopyName,
  queueMutation,
  removePlanLocal,
  termKey,
  upsertPlanLocal,
  type LocalPlan,
  type PlannerLoadState,
  type PlannerServerLoad,
  type TimetableStore,
} from "@/lib/timetable/store";
import type { PlanSection } from "@/lib/timetable/schema";
import { migrateLegacyCart } from "@/lib/timetable/migrate-legacy-cart";

type AddResult =
  | { ok: true }
  | { ok: false; error: "missing" | "duplicate" | "same-course" };

export type PlannerContextValue = {
  store: TimetableStore;
  activePlan?: LocalPlan;
  loadState: PlannerLoadState;
  serverLoad: PlannerServerLoad;
  currentTerm: PlanTerm | null;
  syncState: "idle" | "saving" | "offline" | "error" | "conflict";
  addSection: (clientRef: string, section: PlanSection) => AddResult;
  replaceSection: (
    clientRef: string,
    oldKey: string,
    section: PlanSection,
  ) => void;
  removeSection: (clientRef: string, key: string) => void;
  setPlanSections: (
    clientRef: string,
    sections: PlanSection[],
  ) => { ok: true } | { ok: false; error: "missing" | "invalid" };
  createPlan: (name: string) => LocalPlan | null;
  duplicatePlan: (clientRef: string) => LocalPlan | null;
  renamePlan: (clientRef: string, name: string) => void;
  deletePlan: (clientRef: string) => void;
  setActivePlan: (clientRef: string) => void;
  resolveConflict: (
    clientRef: string,
    strategy: "keepLocal" | "useServer",
  ) => Promise<void>;
};

const PlannerContext = createContext<PlannerContextValue | null>(null);

const storageKey = (userId: string) => `timetable:store:v1:${userId}`;

const serverToLocal = (plan: ServerPlan): LocalPlan => ({
  clientRef: plan.client_ref,
  serverId: plan.id,
  name: plan.name,
  year: plan.year,
  sem: plan.sem,
  payload: plan.payload,
  revision: plan.revision,
  updatedAt: plan.updated_at,
  syncState: "idle",
});

const readStore = (userId: string): TimetableStore => {
  if (typeof window === "undefined") return createEmptyStore();
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return createEmptyStore();
    const parsed = JSON.parse(raw) as TimetableStore;
    if (parsed.schemaVersion !== 1) return createEmptyStore();
    return {
      ...createEmptyStore(),
      ...parsed,
      plans: parsed.plans ?? {},
      activePlanByTerm: parsed.activePlanByTerm ?? {},
      outbox: parsed.outbox ?? [],
    };
  } catch {
    return createEmptyStore();
  }
};

const takeLegacyCart = (store: TimetableStore, term: PlanTerm): TimetableStore | null => {
  if (
    typeof window === "undefined" ||
    store.importedLegacyCart ||
    Object.keys(store.plans).length > 0
  ) {
    return null;
  }
  const legacy = window.localStorage.getItem("timetableCart");
  if (!legacy) return null;
  try {
    const migrated = migrateLegacyCart(JSON.parse(legacy), term);
    if (!migrated) return null;
    const clientRef = crypto.randomUUID();
    const plan: LocalPlan = {
      clientRef,
      name: "我的课表",
      year: term.year,
      sem: term.sem,
      payload: migrated,
      revision: 0,
      syncState: "idle",
    };
    window.localStorage.removeItem("timetableCart");
    return queueMutation(upsertPlanLocal({ ...store, importedLegacyCart: true }, plan), {
      type: "create_plan",
      clientRef,
      baseRevision: 0,
    });
  } catch {
    window.localStorage.removeItem("timetableCart");
    return null;
  }
};

export const TimetablePlannerProvider = ({
  children,
}: {
  children: ReactNode;
}) => {
  const { user, isLoaded } = useUser();
  const userId = user?.id;
  const [store, setStore] = useState<TimetableStore>(() => createEmptyStore());
  const [hydrated, setHydrated] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [serverLoad, setServerLoad] = useState<PlannerServerLoad>("pending");
  const storeRef = useRef(store);
  const flushTimer = useRef<ReturnType<typeof setTimeout>>();
  const flushPromiseRef = useRef<Promise<void> | null>(null);
  const flushOutboxRef = useRef<() => Promise<void>>(async () => {});
  const userIdRef = useRef(userId);
  const flushGenerationRef = useRef(0);

  storeRef.current = store;
  userIdRef.current = userId;

  const persist = useCallback(
    (next: TimetableStore) => {
      if (!userId || typeof window === "undefined") return;
      window.localStorage.setItem(storageKey(userId), JSON.stringify(next));
    },
    [userId],
  );

  const updateStore = useCallback(
    (next: TimetableStore) => {
      storeRef.current = next;
      setStore(next);
      persist(next);
    },
    [persist],
  );

  const flushOutbox = useCallback((): Promise<void> => {
    const ownerUserId = userIdRef.current;
    if (!ownerUserId) return Promise.resolve();
    const inFlight = flushPromiseRef.current;
    if (inFlight) return inFlight;

    const generation = flushGenerationRef.current;
    const stillOwned = () =>
      userIdRef.current === ownerUserId && flushGenerationRef.current === generation;

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const next = {
        ...storeRef.current,
        plans: Object.fromEntries(
          Object.entries(storeRef.current.plans).map(([key, plan]) => [
            key,
            { ...plan, syncState: "offline" as const },
          ]),
        ),
      };
      updateStore(next);
      return Promise.resolve();
    }

    let resolveRun: () => void = () => {};
    const run = new Promise<void>((resolve) => {
      resolveRun = resolve;
    });
    flushPromiseRef.current = run;

    const applyMutation = (
      clientRef: string,
      mutationId: string,
      patch: Partial<LocalPlan> | "delete",
      snapshot?: LocalPlan,
    ) => {
      const fresh = storeRef.current;
      if (patch === "delete") {
        const removed = removePlanLocal(fresh, clientRef);
        updateStore({
          ...removed,
          outbox: removed.outbox.filter((item) => item.id !== mutationId),
        });
        return;
      }

      const base = fresh.plans[clientRef] ?? snapshot;
      updateStore({
        ...fresh,
        plans: base
          ? {
              ...fresh.plans,
              [clientRef]: { ...base, ...patch },
            }
          : fresh.plans,
        outbox: fresh.outbox.filter((item) => item.id !== mutationId),
      });
    };

    void (async () => {
      try {
        while (storeRef.current.outbox.length > 0) {
          if (!stillOwned()) break;

          const mutation = storeRef.current.outbox[0];
          const plan = storeRef.current.plans[mutation.clientRef];

          try {
            if (mutation.type === "create_plan" && plan) {
              const serverPlan = await createPlanApi({
                clientRef: plan.clientRef,
                name: plan.name,
                year: plan.year,
                sem: plan.sem,
                payload: plan.payload,
              });
              if (!stillOwned()) break;
              applyMutation(
                plan.clientRef,
                mutation.id,
                {
                  serverId: serverPlan.id,
                  revision: serverPlan.revision,
                  updatedAt: serverPlan.updated_at,
                  syncState: "idle",
                },
                plan,
              );
            } else if (mutation.type === "update_plan" && plan?.serverId) {
              const serverPlan = await updatePlanApi(plan.serverId, {
                baseRevision: mutation.baseRevision,
                name: mutation.name,
                payload: mutation.payload,
              });
              if (!stillOwned()) break;
              applyMutation(
                plan.clientRef,
                mutation.id,
                {
                  name: serverPlan.name,
                  payload: serverPlan.payload,
                  revision: serverPlan.revision,
                  updatedAt: serverPlan.updated_at,
                  syncState: "idle",
                },
                plan,
              );
            } else if (mutation.type === "delete_plan" && plan?.serverId) {
              await deletePlanApi(plan.serverId);
              if (!stillOwned()) break;
              applyMutation(plan.clientRef, mutation.id, "delete");
            } else {
              const fresh = storeRef.current;
              updateStore({
                ...fresh,
                outbox: fresh.outbox.filter((item) => item.id !== mutation.id),
              });
            }
          } catch (error) {
            const conflict = error instanceof TimetableApiError && error.status === 409;
            if (stillOwned() && plan) {
              const fresh = storeRef.current;
              const base = fresh.plans[plan.clientRef] ?? plan;
              updateStore({
                ...fresh,
                plans: {
                  ...fresh.plans,
                  [plan.clientRef]: {
                    ...base,
                    syncState: conflict ? ("conflict" as const) : ("error" as const),
                  },
                },
              });
            }
            break;
          }
        }
      } finally {
        if (flushPromiseRef.current === run) flushPromiseRef.current = null;
        resolveRun();
      }
    })();

    return run;
  }, [updateStore]);

  flushOutboxRef.current = flushOutbox;

  const scheduleFlush = useCallback(() => {
    if (flushTimer.current) clearTimeout(flushTimer.current);
    flushTimer.current = setTimeout(() => {
      void flushOutbox();
    }, 800);
  }, [flushOutbox]);

  useEffect(() => {
    return () => {
      if (flushTimer.current) {
        clearTimeout(flushTimer.current);
        flushTimer.current = undefined;
      }
      if (storeRef.current.outbox.length > 0) void flushOutboxRef.current();
    };
  }, []);

  const queuePlanSync = useCallback(
    (clientRef: string, name?: string) => {
      const plan = storeRef.current.plans[clientRef];
      if (!plan) return;

      const next = coalesceOutbox(storeRef.current, {
        type: plan.serverId ? "update_plan" : "create_plan",
        clientRef,
        baseRevision: plan.revision,
        name,
        payload: plan.payload,
      });
      updateStore(next);
      scheduleFlush();
    },
    [scheduleFlush, updateStore],
  );

  useEffect(() => {
    flushGenerationRef.current += 1;

    if (!isLoaded) {
      setHydrated(false);
      return;
    }

    if (!userId) {
      setHydrated(false);
      const empty = createEmptyStore();
      storeRef.current = empty;
      setStore(empty);
      setLoadedFor(null);
      setServerLoad("pending");
      return;
    }

    let cancelled = false;
    setServerLoad("pending");
    setLoadedFor(null);
    const local = readStore(userId);
    const initial = local.currentTerm
      ? takeLegacyCart(local, local.currentTerm) ?? local
      : local;
    updateStore(initial);
    setLoadedFor(userId);
    setHydrated(true);

    const loadServer = async () => {
      try {
        const { plans: serverPlans, currentTerm } = await listPlans();
        if (cancelled) return;
        let next: TimetableStore = { ...storeRef.current, currentTerm };
        for (const serverPlan of serverPlans) {
          const pending = next.outbox.some(
            (mutation) => mutation.clientRef === serverPlan.client_ref,
          );
          if (!pending) next = upsertPlanLocal(next, serverToLocal(serverPlan), false);
        }
        next = takeLegacyCart(next, currentTerm) ?? next;
        updateStore(next);
        setServerLoad("ok");
      } catch {
        if (!cancelled) setServerLoad("failed");
      }
    };

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setServerLoad("failed");
    } else {
      void loadServer();
    }

    const onOnline = () => {
      void (async () => {
        await flushOutbox();
        if (!storeRef.current.currentTerm) await loadServer();
      })();
    };
    window.addEventListener("online", onOnline);
    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
    };
  }, [flushOutbox, isLoaded, updateStore, userId]);

  const addSection = useCallback(
    (clientRef: string, section: PlanSection): AddResult => {
      const result = applyAddSection(storeRef.current, clientRef, section);
      if (result.error) return { ok: false, error: result.error };
      updateStore(result.store);
      queuePlanSync(clientRef);
      return { ok: true };
    },
    [queuePlanSync, updateStore],
  );

  const replaceSection = useCallback(
    (clientRef: string, oldKey: string, section: PlanSection) => {
      const next = applyReplaceSection(storeRef.current, clientRef, oldKey, section);
      updateStore(next);
      queuePlanSync(clientRef);
    },
    [queuePlanSync, updateStore],
  );

  const removeSection = useCallback(
    (clientRef: string, key: string) => {
      const next = applyRemoveSection(storeRef.current, clientRef, key);
      updateStore(next);
      queuePlanSync(clientRef);
    },
    [queuePlanSync, updateStore],
  );

  const setPlanSections = useCallback(
    (clientRef: string, sections: PlanSection[]) => {
      const result = applySetSections(storeRef.current, clientRef, sections);
      if (result.error) return { ok: false as const, error: result.error };
      updateStore(result.store);
      queuePlanSync(clientRef);
      return { ok: true as const };
    },
    [queuePlanSync, updateStore],
  );

  const createPlan = useCallback(
    (name: string): LocalPlan | null => {
      const term = storeRef.current.currentTerm;
      if (!term) return null;
      const clientRef = crypto.randomUUID();
      const plan: LocalPlan = {
        clientRef,
        name,
        year: term.year,
        sem: term.sem,
        payload: { schemaVersion: 1, sections: [] },
        revision: 0,
        syncState: "idle",
      };
      const next = queueMutation(upsertPlanLocal(storeRef.current, plan), {
        type: "create_plan",
        clientRef,
        baseRevision: 0,
      });
      updateStore(next);
      scheduleFlush();
      return plan;
    },
    [scheduleFlush, updateStore],
  );

  const duplicatePlan = useCallback(
    (clientRef: string): LocalPlan | null => {
      const source = storeRef.current.plans[clientRef];
      if (!source) return null;
      if (!storeRef.current.currentTerm) return null;

      const names = Object.values(storeRef.current.plans).map((plan) => plan.name);
      const newClientRef = crypto.randomUUID();
      const plan: LocalPlan = {
        clientRef: newClientRef,
        name: duplicatePlanCopyName(source.name, names),
        year: source.year,
        sem: source.sem,
        payload: structuredClone(source.payload),
        revision: 0,
        syncState: "idle",
      };
      const next = queueMutation(upsertPlanLocal(storeRef.current, plan), {
        type: "create_plan",
        clientRef: newClientRef,
        baseRevision: 0,
      });
      updateStore(next);
      scheduleFlush();
      return plan;
    },
    [scheduleFlush, updateStore],
  );

  const renamePlan = useCallback(
    (clientRef: string, name: string) => {
      const plan = storeRef.current.plans[clientRef];
      if (!plan) return;
      updateStore(
        upsertPlanLocal(storeRef.current, { ...plan, name }, false),
      );
      queuePlanSync(clientRef, name);
    },
    [queuePlanSync, updateStore],
  );

  const deletePlan = useCallback(
    (clientRef: string) => {
      const plan = storeRef.current.plans[clientRef];
      if (!plan) return;
      const next = plan.serverId
        ? queueMutation(removePlanLocal(storeRef.current, clientRef), {
            type: "delete_plan",
            clientRef,
            baseRevision: plan.revision,
          })
        : removePlanLocal(storeRef.current, clientRef);
      updateStore(next);
      scheduleFlush();
    },
    [scheduleFlush, updateStore],
  );

  const setActivePlan = useCallback(
    (clientRef: string) => {
      const plan = storeRef.current.plans[clientRef];
      if (!plan) return;
      updateStore({
        ...storeRef.current,
        activePlanByTerm: {
          ...storeRef.current.activePlanByTerm,
          [termKey(plan.year, plan.sem)]: clientRef,
        },
      });
    },
    [updateStore],
  );

  const resolveConflict = useCallback(
    async (clientRef: string, strategy: "keepLocal" | "useServer") => {
      const plan = storeRef.current.plans[clientRef];
      if (!plan?.serverId) return;

      if (strategy === "useServer") {
        const plans = (await listPlans({ year: plan.year, sem: plan.sem })).plans;
        const serverPlan = plans.find((item) => item.id === plan.serverId);
        if (serverPlan) {
          const withoutPending = {
            ...storeRef.current,
            outbox: storeRef.current.outbox.filter(
              (mutation) => mutation.clientRef !== clientRef,
            ),
          };
          updateStore(upsertPlanLocal(withoutPending, serverToLocal(serverPlan), false));
        }
        return;
      }

      const latest = (await listPlans({ year: plan.year, sem: plan.sem })).plans;
      const serverPlan = latest.find((item) => item.id === plan.serverId);
      if (!serverPlan) return;
      const next = {
        ...storeRef.current,
        plans: {
          ...storeRef.current.plans,
          [clientRef]: { ...plan, revision: serverPlan.revision, syncState: "idle" as const },
        },
      };
      updateStore(next);
      queuePlanSync(clientRef);
    },
    [queuePlanSync, updateStore],
  );

  const currentTerm = store.currentTerm ?? null;

  const activePlan = useMemo(() => {
    if (!currentTerm) return undefined;
    const activeRef = store.activePlanByTerm[termKey(currentTerm.year, currentTerm.sem)];
    const pointed = activeRef ? store.plans[activeRef] : undefined;
    if (pointed && pointed.year === currentTerm.year && pointed.sem === currentTerm.sem) {
      return pointed;
    }
    return Object.values(store.plans).find(
      (plan) => plan.year === currentTerm.year && plan.sem === currentTerm.sem,
    );
  }, [currentTerm, store]);

  const loadState = useMemo((): PlannerLoadState => {
    if (!isLoaded) return "loading";
    if (!userId) return "signed_out";
    if (loadedFor !== userId) return "loading";
    if (!currentTerm && serverLoad === "pending") return "loading";
    return "ready";
  }, [currentTerm, isLoaded, loadedFor, serverLoad, userId]);

  const syncState = useMemo(() => {
    if (!hydrated) return "idle" as const;
    if (Object.values(store.plans).some((plan) => plan.syncState === "conflict")) {
      return "conflict" as const;
    }
    if (Object.values(store.plans).some((plan) => plan.syncState === "error")) {
      return "error" as const;
    }
    if (store.outbox.length > 0) return "saving" as const;
    return "idle" as const;
  }, [hydrated, store]);

  const value = useMemo<PlannerContextValue>(
    () => ({
      store,
      activePlan,
      loadState,
      serverLoad,
      currentTerm,
      syncState,
      addSection,
      replaceSection,
      removeSection,
      setPlanSections,
      createPlan,
      duplicatePlan,
      renamePlan,
      deletePlan,
      setActivePlan,
      resolveConflict,
    }),
    [
      activePlan,
      addSection,
      createPlan,
      duplicatePlan,
      deletePlan,
      loadState,
      removeSection,
      setPlanSections,
      renamePlan,
      replaceSection,
      resolveConflict,
      serverLoad,
      currentTerm,
      setActivePlan,
      store,
      syncState,
    ],
  );

  return <PlannerContext.Provider value={value}>{children}</PlannerContext.Provider>;
};

export const useTimetablePlanner = () => {
  const context = useContext(PlannerContext);
  if (!context) {
    throw new Error("useTimetablePlanner must be used within TimetablePlannerProvider");
  }
  return context;
};
