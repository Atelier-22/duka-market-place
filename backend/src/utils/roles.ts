import { ActorRole } from './orderStateMachine';

export function hasOversight(role: string | undefined): boolean {
  return role === 'admin' || role === 'super_admin';
}

export function sideOf(order: { customer_id: string; shopper_id: string }, user: { id: string; role: ActorRole }): ActorRole {
  if (order.shopper_id === user.id) return 'shopper';
  if (order.customer_id === user.id) return 'customer';
  return user.role;
}
