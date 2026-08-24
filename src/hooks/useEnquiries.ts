import { useQuery } from '@tanstack/react-query';
import { fetchEnquiries, fetchEnquiryRemarks } from '@/lib/queries';

export function useEnquiries() {
  return useQuery({
    queryKey: ['enquiries'],
    queryFn: () => fetchEnquiries(),
  });
}

/** Full conversation history for one lead — only fetched while its modal is open. */
export function useEnquiryRemarks(enquiryId: string | null) {
  return useQuery({
    queryKey: ['enquiry_remarks', enquiryId],
    queryFn: () => fetchEnquiryRemarks(enquiryId as string),
    enabled: !!enquiryId,
  });
}
