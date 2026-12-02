import { useQuery } from '@tanstack/react-query';
import { api } from './client';

export interface Shop {
  shopName: string;
  costumePrice: number;
  bookingFee: number;
  deposit: number;
  pickupTime: string;
  returnTime: string;
  pickupAddress: string;
  contacts: { phone: string; viber: string; telegram: string; whatsapp: string; email: string };
  today: string;
  maxBookingDate: string;
  categories: { id: string; name: string; set: 'COSTUME' | 'ITEM' }[];
}

export interface Costume {
  id: string;
  name: string;
  description: string;
  ageMin: number;
  ageMax: number;
  heightMin: number;
  heightMax: number;
  status: string;
  photos: { id: string; url: string }[];
  pieces: string[];
  categoryIds: string[];
  free?: boolean | null;
}

export interface Item {
  id: string;
  name: string;
  description: string;
  price: number;
  unit: string | null;
  weightGrams: number;
  returnable: boolean;
  stock: number;
  status: string;
  photos: { id: string; url: string }[];
  categoryIds: string[];
}

export const useShop = () => useQuery({ queryKey: ['shop'], queryFn: () => api.get<Shop>('/shop'), staleTime: 60_000 });

export interface Me {
  role: 'OWNER' | 'CUSTOMER' | null;
  customer?: { name: string; phone: string; email: string | null };
}
export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api.get<Me>('/me'), staleTime: 30_000 });
