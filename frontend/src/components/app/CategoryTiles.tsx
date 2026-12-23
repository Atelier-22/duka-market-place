import { Link } from 'react-router-dom';
import { categoryLabel } from '../../market/format';
import { categoryStyle } from '../../market/categoryStyle';

export function CategoryTiles({ categories }: { categories: { category: string; products: number }[] }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {categories.map(({ category, products }) => {
        const { icon: Icon, tone } = categoryStyle(category);
        return (
          <Link key={category} to={`/marketplace?category=${category}`} className={`app-tile app-tile--${tone} app-press relative h-28 overflow-hidden rounded-[1.4rem] p-4`}>
            <span className="block text-[17px] font-semibold leading-tight">{categoryLabel(category)}</span>
            <span className="mt-0.5 block text-[13px] opacity-85">{products} item{products === 1 ? '' : 's'}</span>
            <Icon size={62} strokeWidth={1.5} className="absolute -bottom-2 -right-1 -rotate-12 opacity-90" aria-hidden />
          </Link>
        );
      })}
    </div>
  );
}
