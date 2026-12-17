

import { useMemo } from "react";
import Box from "../../primitives/Box";
import { SVG } from "../base/SVG";
import PropTypes from "prop-types";
import { getChartWidthAndHeightWithMargins } from "../../utils/border";
import { normalizeQuantiles } from "../../utils/quantiles";
import { scaleLinear } from "@visx/scale";
import { TextLabel } from "../../text/TextLabel";
import _ from "lodash"
import { Text } from "@visx/text";
import { abbreviateNumber } from "../../transforms/numbers";
import { AxisLeft } from "@visx/axis";
import { getStrokeColor } from "../../colors/stroke";
import { getFillColor } from "../../colors/fill";

MinimalBoxplots.propTypes = {
    qs: PropTypes.arrayOf(PropTypes.object),
    boxWidth : PropTypes.number,
    width: PropTypes.number, 
    height: PropTypes.number,
    margins: PropTypes.object,
    rerender: PropTypes.arrayOf(PropTypes.number),
    showMedian: PropTypes.bool,
    medianSuffix: PropTypes.string,
    roundToDigits: PropTypes.number,
    yaxisLabel : PropTypes.string,
    highlightIndex: PropTypes.number,
    onBoxMouseEnter: PropTypes.func,
    onBoxMouseLeave: PropTypes.func,
    background: PropTypes.string
}

/**
 * 
 * 
 * @param {*} param0 
 * @returns 
 */
export function MinimalBoxplots({ qs: rawQs, boxWidth = 30, width = 90, height = 150, margins = { left: 20, right: 5, bottom: 5, top: 5 }, yaxisLabel = "value", rerender, showMedian = true, medianSuffix = "", roundToDigits = 1, preYScale, fill = "#efefef", spaceBetween = 10, indicateN = true, verticalLineAtZero = true, xtickLabels = [], showYAxis = true, markerValues, markerLabels, darkmode = false, highlightIndex, onBoxMouseEnter, onBoxMouseLeave, background }) {
    const defaultFill = darkmode ? "#3a3a3a" : "#efefef"
    const qs = useMemo(() => (rawQs ?? []).map(normalizeQuantiles), [rawQs])
    const { chartHeight, chartWidth } = getChartWidthAndHeightWithMargins({ width, height, margins })
    // fit all boxes incl. spacing into the available chart width
    const maxBoxWidth = qs.length > 1 ? (chartWidth - (qs.length - 1) * spaceBetween) / qs.length : chartWidth
    const checkedBoxWidth = _.isNumber(boxWidth) && boxWidth < maxBoxWidth ? boxWidth : Math.max(maxBoxWidth, 0)
    const fills = _.isArray(fill) && fill.length === qs.length ? fill : qs.map(() => fill !== undefined ? fill : defaultFill)
    const boxX = (i) => margins.left + checkedBoxWidth / 2 + (i * checkedBoxWidth) + (i * spaceBetween)
    const yScale = useMemo(() => {
        if (_.isFunction(preYScale)) return preYScale
        // guard against empty data (e.g. loading state): fall back to a dummy domain
        if (qs.length === 0) return scaleLinear({ domain: [1, 0], range: [margins.top, margins.top + chartHeight] })
        const max = _.maxBy(qs, (q) => q.max).max
        const min = _.minBy(qs, (q) => q.min).min

        return scaleLinear(
            {
                domain: [max, min],
                range: [margins.top, margins.top + chartHeight],
                nice: true
            }
        )
    }, [qs, preYScale, chartHeight, margins, rerender])
    return (
        <SVG {...{ width, height }}>
            {_.isString(background) ? <rect x={0} y={0} width={width} height={height} fill={background} /> : null}
            {showYAxis && <AxisLeft  scale={yScale}
                left={margins.left-spaceBetween}
                top={0}
                label={yaxisLabel}
                stroke={getStrokeColor(darkmode)}
                tickStroke={getStrokeColor(darkmode)}
                labelProps={{ fontSize: 10, textAnchor: "middle", verticalAnchor: "end", fill: getFillColor(darkmode) }}
                tickLabelProps={() => ({ fontSize: 10, textAnchor: "end", verticalAnchor: "middle", fill: getFillColor(darkmode) })}
                />}
            {verticalLineAtZero ? <line x1={margins.left} x2={margins.left + chartWidth} y1={yScale(0)} y2={yScale(0)} stroke={getStrokeColor(darkmode)} strokeWidth={1} /> : null}

            {qs.map((q, i) => {
                const isHighlighted = _.isNumber(highlightIndex) && highlightIndex === i
                const isDimmed = _.isNumber(highlightIndex) && !isHighlighted
                const hasHoverHandlers = _.isFunction(onBoxMouseEnter) || _.isFunction(onBoxMouseLeave)
                return <g key={`boxplot-${i}`} opacity={isDimmed ? 0.2 : 1}
                    onMouseEnter={_.isFunction(onBoxMouseEnter) ? () => onBoxMouseEnter(i) : undefined}
                    onMouseLeave={_.isFunction(onBoxMouseLeave) ? () => onBoxMouseLeave() : undefined}>
                    <Box x={boxX(i)} q25={yScale(q.q25)} q75={yScale(q.q75)} max={yScale(q.max)} min={yScale(q.min)} median={yScale(q.median)} width={checkedBoxWidth} fill={fills[i]} strokeWidth={isHighlighted ? 1.5 : undefined} darkmode={darkmode} />
                    {hasHoverHandlers ? <rect x={boxX(i) - checkedBoxWidth / 2} y={margins.top} width={checkedBoxWidth + spaceBetween} height={chartHeight} fill="transparent" style={{ pointerEvents: "all" }} /> : null}
                </g>
            })}
            {xtickLabels.map((label, i) => <Text key={`boxplot-xtick-${i}`} x={boxX(i)} y={height - margins.bottom} dy={0} fontSize={10} fill={_.isNumber(highlightIndex) && highlightIndex === i ? "#ae0000" : getFillColor(darkmode)} fontWeight={_.isNumber(highlightIndex) && highlightIndex === i ? 700 : undefined} verticalAnchor={"middle"} textAnchor={"end"} angle={-90}>{label}</Text>)}
            {indicateN ? qs.map((q, i) => <Text
                key={`idnicate-n-boxplot${i}`}
                x={boxX(i)}
                y={yScale(q.max)}
                dy={-4}
                verticalAnchor={"bottom"}
                textAnchor={"middle"}
                fill={getFillColor(darkmode)}>
                {abbreviateNumber(q.N)}</Text>) : null}
            
            {showMedian ? qs.map((q, i) => <TextLabel key={`boxplot-median-${i}`} 
                x={boxX(i)}
                dx={2}
                y={yScale(q.median)}
                labelTexts={[`${_.round(q.median, roundToDigits)} ${medianSuffix}`]} verticalAnchor={"middle"} textAnchor={"start"} totalYOffset={0} darkmode={darkmode} />) : null}
            {_.isArray(markerValues) ? qs.map((q, i) => {
                const markerValue = markerValues[i]
                if (!_.isNumber(markerValue)) return null
                const cx = boxX(i)
                const cy = yScale(markerValue)
                const markerLabel = _.isArray(markerLabels) ? markerLabels[i] : undefined
                const labelText = _.isString(markerLabel) ? `${markerLabel} (${_.round(markerValue, roundToDigits)})` : `${_.round(markerValue, roundToDigits)}${medianSuffix}`
                return <g key={`boxplot-marker-${i}`}>
                    <circle cx={cx} cy={cy} r={4} fill="none" stroke="#ae0000" strokeWidth={2} />
                    <TextLabel x={cx} dx={checkedBoxWidth / 2 + 4} y={cy} labelTexts={[labelText]} verticalAnchor="middle" textAnchor="start" totalYOffset={0} darkmode={darkmode} />
                </g>
            }) : null}
            {!showYAxis && _.isString(yaxisLabel) && <Text x={margins.left} dx={-8} y={chartHeight / 2} textAnchor="middle" verticalAnchor="end" angle={-90} fill={getFillColor(darkmode)}>{yaxisLabel}</Text>}
        </SVG>
    )
}