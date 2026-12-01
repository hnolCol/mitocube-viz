import { useMemo, useRef, useState } from "react"
import PropTypes from "prop-types"
import _ from "lodash"
import { scaleTime, scaleLinear } from "@visx/scale"
import { AxisBottom, AxisLeft } from "@visx/axis"
import { SVG } from "../base/SVG"
import { useTooltip, useTooltipInPortal } from "@visx/tooltip"
import { localPoint } from "@visx/event"
import { abbreviateNumber } from "../../transforms/numbers"

const MARGINS = { left: 50, right: 12, top: 10, bottom: 25 }
const MIN_BRUSH_MS = 86400000

/**
 * @description Stacked area chart of the number of entries per category (e.g. submissions
 * per state) per day, stacked bottom-up in the order of stateOrder. colors come from
 * colorOf(state_tag). Hovering shows a tooltip for the nearest day (content via the
 * renderTooltip render prop). Dragging a rectangle horizontally selects a time range
 * which is committed via onBrushEnd([startMs, endMs]) on mouse up (brush like the visx
 * brush, but on the same capture rect as the hover so the tooltips keep working).
 */
export function HeartbeatCumulativeChart({
    cumulative = [],
    width = 900,
    height = 260,
    domain = undefined,
    stateOrder = [],
    colorOf = () => "#cfcfcf",
    tickFormat = (value) => value.toLocaleDateString(),
    renderTooltip = undefined,
    onBrushEnd = undefined,
    selection = undefined,
    brushSelectionColor = "#484848"
}) {
    const {
        tooltipData, tooltipLeft, tooltipTop, tooltipOpen,
        showTooltip, hideTooltip
    } = useTooltip()
    const { containerRef, TooltipInPortal } = useTooltipInPortal({ detectBounds: true, scroll: true })

    const brushStartRef = useRef(null)
    const [brushSelection, setBrushSelection] = useState(null)

    const chartWidth = Math.max(width - MARGINS.left - MARGINS.right, 100)
    const chartHeight = Math.max(height - MARGINS.top - MARGINS.bottom, 50)
    const clipPathId = useMemo(() => `heartbeat-cumulative-clip-${_.uniqueId()}`, [])

    // cum[idx][stateIdx] = sum of the counts of the states 0..stateIdx at row idx
    const cum = useMemo(() => cumulative.map((row) => {
        const values = []
        stateOrder.forEach((state_tag, stateIdx) => {
            values.push((stateIdx > 0 ? values[stateIdx - 1] : 0) + _.get(row.counts, String(state_tag), 0))
        })
        return values
    }), [cumulative, stateOrder])

    const yMax = useMemo(() => {
        const totals = cumulative.map((row) => _.sum(_.values(row.counts)))
        return Math.max(_.max(totals) || 0, 1)
    }, [cumulative])

    const xScale = useMemo(() => scaleTime({
        domain: _.isArray(domain) && domain.length === 2
            ? domain
            : [_.get(cumulative, [0, "date"], 0), _.get(cumulative, [cumulative.length - 1, "date"], 1)],
        range: [0, chartWidth]
    }), [cumulative, chartWidth, domain])

    const yScale = useMemo(() => scaleLinear({
        domain: [0, yMax],
        range: [chartHeight, 0],
        nice: true
    }), [yMax, chartHeight])

    const paths = useMemo(() => stateOrder.map((state_tag, stateIdx) => {
        const top = cumulative.map((row, idx) => `${xScale(row.date)},${yScale(cum[idx][stateIdx])}`)
        const bottom = cumulative.map((row, idx) => (
            `${xScale(row.date)},${yScale(stateIdx > 0 ? cum[idx][stateIdx - 1] : 0)}`
        )).reverse()
        const d = `M${[...top, ...bottom].join(" L")} Z`
        return { state_tag, d }
    }), [cum, cumulative, stateOrder, xScale, yScale])

    const timeFromX = (event) => (
        xScale.invert(localPoint(event.target.ownerSVGElement, event).x - MARGINS.left).valueOf()
    )

    const handleMouseMove = (event) => {
        const time = timeFromX(event)
        if (brushStartRef.current !== null) {
            setBrushSelection([brushStartRef.current, time])
            hideTooltip()
            return
        }
        const nearest = _.minBy(cumulative, (row) => Math.abs(row.date - time))
        const coords = localPoint(event.target.ownerSVGElement, event)
        showTooltip({
            tooltipLeft: coords.x,
            tooltipTop: coords.y,
            tooltipData: nearest || null
        })
    }

    const handleMouseDown = (event) => {
        if (!_.isFunction(onBrushEnd)) return
        brushStartRef.current = timeFromX(event)
        setBrushSelection(null)
    }

    const handleMouseUp = () => {
        if (brushStartRef.current === null) return
        const selection = brushSelection
        brushStartRef.current = null
        setBrushSelection(null)
        if (!_.isArray(selection)) return
        const start = Math.min(selection[0], selection[1])
        const end = Math.max(selection[0], selection[1])
        if (end - start >= MIN_BRUSH_MS && _.isFunction(onBrushEnd)) {
            onBrushEnd([start, end])
        }
    }

    return (
        <div ref={containerRef}>
            <SVG width={width} height={height} svgID="heartbeat-cumulative">
                <defs>
                    <clipPath id={clipPathId}>
                        <rect x={0} y={-MARGINS.top} width={chartWidth} height={chartHeight + MARGINS.top} />
                    </clipPath>
                </defs>
                <g transform={`translate(${MARGINS.left}, ${MARGINS.top})`}>
                    <rect
                        x={0}
                        y={0}
                        width={chartWidth}
                        height={chartHeight}
                        fill="transparent"
                        onMouseMove={handleMouseMove}
                        onMouseDown={handleMouseDown}
                        onMouseUp={handleMouseUp}
                        onMouseLeave={() => { brushStartRef.current = null; setBrushSelection(null); hideTooltip() }}
                    />
                    {_.isArray(brushSelection) ? (
                        <rect
                            x={xScale(_.min(brushSelection))}
                            y={0}
                            width={Math.max(xScale(_.max(brushSelection)) - xScale(_.min(brushSelection)), 0)}
                            height={chartHeight}
                            fill={brushSelectionColor}
                            opacity={0.15}
                            pointerEvents="none"
                        />
                    ) : null}
                    <g clipPath={`url(#${clipPathId})`} pointerEvents="none">
                        {paths.map(({ state_tag, d }) => (
                            <path
                                key={state_tag}
                                d={d}
                                fill={colorOf(state_tag)}
                                opacity={0.85}
                            />
                        ))}
                    </g>
                    {_.isArray(selection) && brushStartRef.current === null ? (
                        <rect
                            x={_.clamp(xScale(selection[0]), 0, chartWidth)}
                            y={0}
                            width={Math.max(_.clamp(xScale(selection[1]), 0, chartWidth) - _.clamp(xScale(selection[0]), 0, chartWidth), 0)}
                            height={chartHeight}
                            fill={brushSelectionColor}
                            opacity={0.12}
                            stroke={brushSelectionColor}
                            strokeOpacity={0.5}
                            strokeWidth={1}
                            pointerEvents="none"
                        />
                    ) : null}
                    <AxisLeft scale={yScale} tickFormat={(v) => abbreviateNumber(v)} pointerEvents="none" />
                    <AxisBottom
                        top={chartHeight}
                        scale={xScale}
                        numTicks={Math.max(Math.floor(chartWidth / 130), 3)}
                        tickFormat={tickFormat}
                        pointerEvents="none"
                    />
                </g>
            </SVG>
            {tooltipOpen && tooltipData ? (
                <TooltipInPortal top={tooltipTop} left={tooltipLeft}>
                    {_.isFunction(renderTooltip) ? renderTooltip(tooltipData) : null}
                </TooltipInPortal>
            ) : null}
        </div>
    )
}

HeartbeatCumulativeChart.propTypes = {
    cumulative: PropTypes.array.isRequired,
    width: PropTypes.number,
    height: PropTypes.number,
    domain: PropTypes.arrayOf(PropTypes.number),
    stateOrder: PropTypes.array,
    colorOf: PropTypes.func,
    tickFormat: PropTypes.func,
    renderTooltip: PropTypes.func,
    onBrushEnd: PropTypes.func,
    selection: PropTypes.arrayOf(PropTypes.number),
    brushSelectionColor: PropTypes.string
}
