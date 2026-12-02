export type PostServiceId = 'NOVA_POST' | 'UKRPOSHTA' | 'MEEST';

export type ParcelStatus = 'IN_TRANSIT' | 'AT_BRANCH' | 'RECEIVED' | 'RETURNING' | 'RETURNED' | 'UNKNOWN';

/**
 * Post service port. Shaped after Nova Post API 2.0 (https://developers.novaposhta.ua):
 * InternetDocument.getDocumentPrice for rates, TrackingDocument.getStatusDocuments for tracking.
 */
export interface PostProvider {
  name: string;
  /** Delivery charge in kopecks for a parcel of the given weight, branch to branch, within Ukraine. */
  rate(service: PostServiceId, weightGrams: number): number;
  registerParcel(service: PostServiceId, trackingNumber: string): Promise<void>;
  status(trackingNumber: string): Promise<ParcelStatus>;
}
