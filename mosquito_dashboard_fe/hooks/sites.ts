import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { getSites, type SitesParams } from "@/queries/dashboard/sitesQueries"

export const useSites = (params: SitesParams, enabled = true) =>
  useQuery({
    queryKey: ["dashboard", "sites", params],
    queryFn: () => getSites(params),
    enabled,
    // Keep the picker and table on screen while a new selection loads.
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  })
