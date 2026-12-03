import type { ReactNode } from 'react';

import { DpExperiment, GraphExperiment, HashTableExperiment, RecursionExperiment } from './experiments/AlgorithmExperiments';
import { FilterExperiment, OpAmpExperiment } from './experiments/AnalogExperiments';
import { ArrayExperiment } from './experiments/ArrayExperiment';
import { OdeExperiment, PhasePortraitExperiment, VectorFieldExperiment } from './experiments/FieldExperiments';
import { LogicExperiment } from './experiments/LogicExperiment';
import { LruExperiment } from './experiments/LruExperiment';
import { MatrixExperiment } from './experiments/MatrixExperiment';
import { CircuitExperiment, MassSpringExperiment } from './experiments/PhysicsExperiments';
import { FunctionPlotExperiment, ParametricExperiment, PolarExperiment } from './experiments/PlotExperiments';
import {
  ConvolutionExperiment,
  FourierSeriesExperiment,
  FourierTransformExperiment,
  SamplingExperiment,
  TaylorExperiment,
} from './experiments/SignalExperiments';
import { StructureExperiment } from './experiments/StructureExperiment';
import { CacheExperiment, HeapExperiment, PagingExperiment, PipelineExperiment } from './experiments/SystemsExperiments';
import type { Visualization } from './schema';

/**
 * The only place a visualisation becomes pixels: a closed switch over the
 * validated schema types, each mapped to a renderer in this app. Unknown
 * types never get here (the validator rejects them).
 */
export function ExperimentView({
  viz,
  onChange,
  hidden = false,
  aside,
  compact,
}: {
  viz: Visualization;
  onChange: (next: Visualization) => void;
  hidden?: boolean;
  aside?: ReactNode;
  compact?: boolean;
}) {
  const common = { hidden, aside, compact };
  switch (viz.type) {
    case 'function-plot':
      return <FunctionPlotExperiment viz={viz} onChange={onChange} {...common} />;
    case 'parametric-plot':
      return <ParametricExperiment viz={viz} onChange={onChange} {...common} />;
    case 'polar-plot':
      return <PolarExperiment viz={viz} onChange={onChange} {...common} />;
    case 'vector-field':
      return <VectorFieldExperiment viz={viz} onChange={onChange} {...common} />;
    case 'phase-portrait':
      return <PhasePortraitExperiment viz={viz} onChange={onChange} {...common} />;
    case 'ode':
      return <OdeExperiment viz={viz} onChange={onChange} {...common} />;
    case 'matrix-2d':
      return <MatrixExperiment viz={viz} onChange={onChange} {...common} />;
    case 'mass-spring-damper':
      return <MassSpringExperiment viz={viz} onChange={onChange} {...common} />;
    case 'rlc':
      return <CircuitExperiment viz={viz} onChange={onChange} {...common} />;
    case 'logic':
      return <LogicExperiment viz={viz} onChange={onChange} {...common} />;
    case 'sorting':
      return <ArrayExperiment viz={viz} onChange={onChange} {...common} />;
    case 'data-structure':
      return <StructureExperiment viz={viz} onChange={onChange} {...common} />;
    case 'lru':
      return <LruExperiment viz={viz} onChange={onChange} {...common} />;
    case 'fourier-series':
      return <FourierSeriesExperiment viz={viz} onChange={onChange} {...common} />;
    case 'fourier-transform':
      return <FourierTransformExperiment viz={viz} onChange={onChange} {...common} />;
    case 'sampling':
      return <SamplingExperiment viz={viz} onChange={onChange} {...common} />;
    case 'taylor':
      return <TaylorExperiment viz={viz} onChange={onChange} {...common} />;
    case 'convolution':
      return <ConvolutionExperiment viz={viz} onChange={onChange} {...common} />;
    case 'op-amp':
      return <OpAmpExperiment viz={viz} onChange={onChange} {...common} />;
    case 'filter':
      return <FilterExperiment viz={viz} onChange={onChange} {...common} />;
    case 'pipeline':
      return <PipelineExperiment viz={viz} onChange={onChange} {...common} />;
    case 'cache':
      return <CacheExperiment viz={viz} onChange={onChange} {...common} />;
    case 'paging':
      return <PagingExperiment viz={viz} onChange={onChange} {...common} />;
    case 'heap':
      return <HeapExperiment viz={viz} onChange={onChange} {...common} />;
    case 'graph':
      return <GraphExperiment viz={viz} onChange={onChange} {...common} />;
    case 'hash-table':
      return <HashTableExperiment viz={viz} onChange={onChange} {...common} />;
    case 'recursion':
      return <RecursionExperiment viz={viz} onChange={onChange} {...common} />;
    case 'dp':
      return <DpExperiment viz={viz} onChange={onChange} {...common} />;
  }
}
