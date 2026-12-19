import "server-only";

import { revalidateTag } from "next/cache";

import { writeAuditLog } from "@/lib/admin-audit";
import { invalidateAfterAcademicDataUpdate } from "@/lib/cache-invalidation";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { mapAppConfigRow, readAppConfig } from "@/lib/config/app-config-core";
import supabaseAdmin from "@/lib/supabase/admin";
import { macauCalendarDate } from "@/lib/time/macau";

export async function markAcademicDataUpdated(actorId: string) {
  const before = await readAppConfig(supabaseAdmin);
  const database_last_update = macauCalendarDate();

  const patch = {
    database_last_update,
    updated_at: new Date().toISOString(),
    updated_by: actorId,
  };

  const { data, error } = await supabaseAdmin
    .from("app_config")
    .update(patch)
    .eq("id", 1)
    .select("current_year, current_sem, is_preenrollment_open, database_last_update, updated_at, updated_by")
    .single();

  if (error) {
    throw new Error(error.message);
  }

  revalidateTag(CACHE_TAGS.appConfig);
  invalidateAfterAcademicDataUpdate();

  await writeAuditLog({
    actorId,
    action: "config.update",
    targetType: "app_config",
    targetId: 1,
    before: { database_last_update: before.databaseLastUpdate },
    after: { database_last_update },
  });

  return mapAppConfigRow(data);
}