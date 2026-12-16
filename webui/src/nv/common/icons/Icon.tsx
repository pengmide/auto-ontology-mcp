// Stand-in for NVIDIA Auto Ontology's frontend/common/icons/Icon.tsx: only the icons the copied
// graph canvas draws. The SVG files are NVIDIA's (Apache-2.0).
import type { FC, SVGProps } from 'react';
import AnalysesSvg from './svg/analyses.svg?react';
import AttributesSvg from './svg/attributes.svg?react';
import CodeBracketSvg from './svg/code-bracket.svg?react';
import ColumnSvg from './svg/column.svg?react';
import MaterializedViewSvg from './svg/materialized-view.svg?react';
import SchemaSvg from './svg/schema.svg?react';
import SystemMetricSvg from './svg/system-metric.svg?react';
import TableSvg from './svg/table.svg?react';
import TermsSvg from './svg/terms.svg?react';
import ViewSvg from './svg/view.svg?react';

export enum IconName {
	Analyses = 'analyses',
	Attributes = 'attributes',
	CodeBracket = 'code-bracket',
	Column = 'column',
	MaterializedView = 'materialized-view',
	Schema = 'schema',
	SystemMetric = 'system-metric',
	Table = 'table',
	Terms = 'terms',
	View = 'view',
}

const icons: Record<IconName, FC<SVGProps<SVGSVGElement>>> = {
	[IconName.Analyses]: AnalysesSvg,
	[IconName.Attributes]: AttributesSvg,
	[IconName.CodeBracket]: CodeBracketSvg,
	[IconName.Column]: ColumnSvg,
	[IconName.MaterializedView]: MaterializedViewSvg,
	[IconName.Schema]: SchemaSvg,
	[IconName.SystemMetric]: SystemMetricSvg,
	[IconName.Table]: TableSvg,
	[IconName.Terms]: TermsSvg,
	[IconName.View]: ViewSvg,
};

export type IconProps = SVGProps<SVGSVGElement> & { name: IconName };

export const Icon: FC<IconProps> = ({ name, ...props }) => {
	const SvgComponent = icons[name];
	return <SvgComponent {...props} />;
};
