import AdminAssistantReportDetailClient from "@/components/admin/admin-assistant-report-detail-client";

export const dynamic = "force-dynamic";

export default async function AdminAssistantReportDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const reportId = Number((await params).id);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    return <p className="text-sm text-muted-foreground">Invalid report id.</p>;
  }
  return <AdminAssistantReportDetailClient reportId={reportId} />;
}