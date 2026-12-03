import { Bell, MessageSquare, Package, ShoppingCart, TriangleAlert } from 'lucide-react';
import type { DashboardResponse } from './contract';
import type { CorbelDashboardData } from '../../components/ui/corbel-sales-dashboard';

const noticeIcons = { cart: ShoppingCart, message: MessageSquare, alert: TriangleAlert, package: Package } as const;

export function adaptDashboardData(data: DashboardResponse['data']): CorbelDashboardData {
  return {
    ...data,
    notices: data.notices.map((notice) => ({ ...notice, icon: noticeIcons[notice.icon] ?? Bell })),
  };
}
