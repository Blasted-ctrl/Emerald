import {
  Atom,
  Binary,
  BookOpen,
  Calculator,
  ChartLine,
  CircuitBoard,
  Code,
  Cpu,
  Database,
  FlaskConical,
  Globe,
  GraduationCap,
  Landmark,
  Languages,
  Microscope,
  Network,
  Sigma,
  SquareFunction,
  Terminal,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';

import type { CourseIcon as CourseIconName } from '@/types/models';
import { iconStroke } from '@/theme/tokens';

export const COURSE_ICON_COMPONENTS: Record<CourseIconName, LucideIcon> = {
  'book-open': BookOpen,
  sigma: Sigma,
  function: SquareFunction,
  cpu: Cpu,
  'circuit-board': CircuitBoard,
  binary: Binary,
  code: Code,
  terminal: Terminal,
  'chart-line': ChartLine,
  calculator: Calculator,
  atom: Atom,
  flask: FlaskConical,
  zap: Zap,
  network: Network,
  database: Database,
  globe: Globe,
  languages: Languages,
  landmark: Landmark,
  microscope: Microscope,
  'graduation-cap': GraduationCap,
};

export function CourseIcon({
  name,
  size = 18,
  color,
}: {
  name: CourseIconName;
  size?: number;
  color: string;
}) {
  const Icon = COURSE_ICON_COMPONENTS[name] ?? BookOpen;
  return <Icon size={size} color={color} strokeWidth={iconStroke} />;
}
