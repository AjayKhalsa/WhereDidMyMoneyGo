import { Utensils, ShoppingBasket, Car, Plane, ShoppingBag, Sparkles, House, HeartPulse, GraduationCap, Gift, Shapes, Coffee, Beer, Pill, Stethoscope, Dumbbell, Smartphone, Wifi, ShieldCheck, Landmark, ReceiptText, Monitor, BookOpen, HeartHandshake, Users, Fuel, TrainFront, Bus, ParkingCircle, Wrench, BedDouble, TicketsPlane, BriefcaseBusiness, Percent, TvMinimal, Bike, CakeSlice, Banknote, Flower2, CreditCard, Scissors, PawPrint, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

const ICONS:Record<string,LucideIcon>={dining:Utensils,essentials:ShoppingBasket,transport:Car,travel:Plane,shopping:ShoppingBag,entertainment:Sparkles,bills:ReceiptText,health:HeartPulse,education:GraduationCap,gifts:Gift,family:Users,home:House,adjustment:Landmark,
  'dining.coffee':Coffee,'dining.tea':Coffee,'dining.drinks':Beer,'dining.groceries':ShoppingBasket,'shopping.personal':Sparkles,'shopping.home':House,'shopping.electronics':Monitor,
  'dining.quick-commerce':Bike,'dining.bakery':CakeSlice,'shopping.marketplace':ShoppingBag,'shopping.beauty':Sparkles,'shopping.salon':Scissors,'essentials.pets':PawPrint,
  'gifts.cash':Banknote,'gifts.flowers':Flower2,'gifts.cards':CreditCard,
  'health.medicine':Pill,'health.doctor':Stethoscope,'health.tests':Stethoscope,'health.gym':Dumbbell,'bills.mobile':Smartphone,'bills.internet':Wifi,'bills.insurance':ShieldCheck,'bills.fees':Landmark,'bills.taxes':Landmark,'bills.subscription':Monitor,'bills.software':Monitor,'bills.professional':BriefcaseBusiness,'bills.bank-fees':Landmark,'bills.interest':Percent,'bills.rent':House,
  'entertainment.ott':TvMinimal,'education.books':BookOpen,'education.courses':GraduationCap,'gifts.donations':HeartHandshake,'transport.fuel':Fuel,'transport.train':TrainFront,'transport.metro':TrainFront,'transport.bus':Bus,'transport.parking':ParkingCircle,'transport.maintenance':Wrench,'travel.hotel':BedDouble,'travel.flight':TicketsPlane};
const TONES:Record<string,string>={dining:'bg-orange-50 text-orange-700',essentials:'bg-emerald-50 text-emerald-700',transport:'bg-blue-50 text-blue-700',travel:'bg-sky-50 text-sky-700',shopping:'bg-pink-50 text-pink-700',entertainment:'bg-violet-50 text-violet-700',bills:'bg-amber-50 text-amber-700',health:'bg-rose-50 text-rose-700',education:'bg-indigo-50 text-indigo-700',gifts:'bg-fuchsia-50 text-fuchsia-700',family:'bg-teal-50 text-teal-700'};
export function categoryTone(id?:string){return TONES[(id??'').split('.')[0]!]??'bg-surface-sunken text-ink-secondary';}
export function CategoryIcon({id,parentId,className}:{id?:string;parentId?:string|null;className?:string}){
  const Icon=ICONS[id??'']??ICONS[parentId??(id??'').split('.')[0]!]??Shapes;
  return <Icon aria-hidden="true" className={cn('h-5 w-5',className)} strokeWidth={1.7}/>;
}
