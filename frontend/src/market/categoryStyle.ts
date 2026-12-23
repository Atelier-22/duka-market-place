import {
  Baby, BookOpen, Car, Dumbbell, Gamepad2, Laptop, LucideIcon, PawPrint, Shirt, ShoppingBasket, Smartphone, Sofa, Sparkles, Store, Tractor,
} from 'lucide-react';

const STYLES: { keys: string[]; icon: LucideIcon; tone: string }[] = [
  { keys: ['phones'], icon: Smartphone, tone: 'blue' },
  { keys: ['electronics', 'computers', 'tv-audio', 'cameras'], icon: Laptop, tone: 'indigo' },
  { keys: ['cars', 'motorcycles', 'bicycles', 'automotive', 'tyres'], icon: Car, tone: 'red' },
  { keys: ['fashion', 'mens', 'womens', 'kids-fashion', 'shoes', 'bags'], icon: Shirt, tone: 'orange' },
  { keys: ['beauty', 'hair', 'health'], icon: Sparkles, tone: 'pink' },
  { keys: ['fitness', 'sports'], icon: Dumbbell, tone: 'red' },
  { keys: ['home', 'furniture', 'kitchen', 'decor', 'lighting', 'garden'], icon: Sofa, tone: 'teal' },
  { keys: ['groceries', 'fresh', 'drinks', 'bakery', 'ready-food'], icon: ShoppingBasket, tone: 'green' },
  { keys: ['baby'], icon: Baby, tone: 'pink' },
  { keys: ['toys', 'gaming'], icon: Gamepad2, tone: 'indigo' },
  { keys: ['agriculture', 'livestock'], icon: Tractor, tone: 'green' },
  { keys: ['books', 'office'], icon: BookOpen, tone: 'orange' },
  { keys: ['pets'], icon: PawPrint, tone: 'teal' },
];

export function categoryStyle(key: string): { icon: LucideIcon; tone: string } {
  return STYLES.find((s) => s.keys.includes(key)) ?? { icon: Store, tone: 'green' };
}
