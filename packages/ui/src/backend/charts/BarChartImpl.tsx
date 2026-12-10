"use client"

import * as React from 'react'
import {
  BarChart as RechartsBarChart,
  Bar,
  LabelList,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts'
import { ChartTooltipContent, resolveChartColor } from './ChartUtils'
import type { BarChartDataItem, BarChartProps } from './BarChart'

type ImplProps = Pick<
  BarChartProps,
  | 'data'
  | 'index'
  | 'categories'
  | 'colors'
  | 'layout'
  | 'valueFormatter'
  | 'showLegend'
  | 'showGridLines'
  | 'showValues'
  | 'categoryLabels'
  | 'animate'
  | 'accessibilityLayer'
> & {
  valueFormatter: (value: number) => string
  /** Fill the host element instead of the fixed default height (bare mode). */
  fillHeight?: boolean
}

export default function BarChartImpl({
  data,
  index,
  categories,
  colors,
  layout = 'vertical',
  valueFormatter,
  showLegend = true,
  showGridLines = true,
  showValues = false,
  categoryLabels,
  animate = true,
  accessibilityLayer = true,
  fillHeight = false,
}: ImplProps) {
  const isHorizontal = layout === 'horizontal'
  const chartHeight = isHorizontal ? Math.max(200, data.length * 28) : 200
  const getBarColor = (idx: number): string => resolveChartColor(colors?.[idx], idx)

  return (
    <ResponsiveContainer width="100%" height={fillHeight ? '100%' : chartHeight}>
      <RechartsBarChart
        data={data}
        layout={isHorizontal ? 'vertical' : 'horizontal'}
        margin={{ top: showValues && !isHorizontal ? 20 : 5, right: showValues && isHorizontal ? 40 : 30, left: 20, bottom: 5 }}
        accessibilityLayer={accessibilityLayer}
      >
        {showGridLines && (
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
        )}
        <XAxis
          type={isHorizontal ? 'number' : 'category'}
          dataKey={isHorizontal ? undefined : index}
          tickFormatter={isHorizontal ? valueFormatter : undefined}
          tick={{ fontSize: 11 }}
        />
        <YAxis
          type={isHorizontal ? 'category' : 'number'}
          dataKey={isHorizontal ? index : undefined}
          tickFormatter={isHorizontal ? undefined : valueFormatter}
          width={isHorizontal ? 90 : 50}
          interval={0}
          tick={{ fontSize: 10 }}
        />
        <Tooltip
          content={
            <ChartTooltipContent
              valueFormatter={valueFormatter}
              categoryLabels={categoryLabels}
              labelFormatter={(label, payload) => {
                const entry = payload?.[0] as { payload?: BarChartDataItem } | undefined
                const item = entry?.payload
                return item?.[index] ? String(item[index]) : label
              }}
            />
          }
          cursor={{ fill: 'hsl(var(--muted))', opacity: 0.2 }}
        />
        {showLegend && categories.length > 1 && (
          <Legend verticalAlign="top" height={36} />
        )}
        {categories.map((category, idx) => (
          <Bar
            key={category}
            dataKey={category}
            fill={getBarColor(idx)}
            radius={isHorizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
            isAnimationActive={animate}
          >
            {showValues ? (
              <LabelList
                dataKey={category}
                position={isHorizontal ? 'right' : 'top'}
                formatter={(value: unknown) => (typeof value === 'number' ? valueFormatter(value) : '')}
                fontSize={11}
                fill="hsl(var(--muted-foreground))"
              />
            ) : null}
          </Bar>
        ))}
      </RechartsBarChart>
    </ResponsiveContainer>
  )
}
