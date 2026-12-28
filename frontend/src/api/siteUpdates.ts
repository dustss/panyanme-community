import { api } from "./client";

export interface SiteUpdateItem {
  id: string;
  title: string;
  body: string;
  version_label: string | null;
  published_by_username: string | null;
  recipient_count: number;
  published_at: string;
}

export interface SiteUpdateListResponse {
  items: SiteUpdateItem[];
  total: number;
  page: number;
  page_size: number;
}

export async function listSiteUpdates(
  page = 1,
  pageSize = 20
): Promise<SiteUpdateListResponse> {
  const { data } = await api.get<SiteUpdateListResponse>("/site-updates", {
    params: { page, page_size: pageSize },
  });
  return data;
}

export async function adminPublishSiteUpdate(input: {
  title: string;
  body: string;
  version_label?: string;
}): Promise<{ announcement: SiteUpdateItem; recipient_count: number }> {
  const { data } = await api.post<{ announcement: SiteUpdateItem; recipient_count: number }>(
    "/admin/site-updates",
    input
  );
  return data;
}

export async function adminListSiteUpdates(
  page = 1,
  pageSize = 20
): Promise<SiteUpdateListResponse> {
  const { data } = await api.get<SiteUpdateListResponse>("/admin/site-updates", {
    params: { page, page_size: pageSize },
  });
  return data;
}
