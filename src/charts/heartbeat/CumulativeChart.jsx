import { useMemo, useRef, useState } from "react"
import PropTypes from "prop-types"
import _ from "lodash"
import { scaleTime, scaleLinear } from "@visx/scale"
import { AxisBottom, AxisLeft } from "@visx/axis"
import { SVG } from "../base/SVG"
import { useTooltip, useTooltipInPortal } from "@visx/tooltip"
import { localPoint } from "@visx/event"
import { abbreviateNumber } from "../../transforms/numbers"

const MARGINS = { left: 50, right: 40, top: 10, bottom: 25 }
const MIN_BRUSH_MS = 86400000
const HANDLE_WIDTH = 6

/**
 * @description Stacked area chart of the number of entries per category (e.g. submissions
 * per state) per day, stacked bottom-up in the order of stateOrder. colors come from
 * colorOf(state_tag). Hovering shows a tooltip for the nearest day (content via the
 * renderTooltip render prop). The chart acts as a fixed overview: the selection prop
 * marks a time range (e.g. the time frame shown in another chart) as a rectangle with
 * thick left and right drag handles. Dragging a new rectangle, or dragging the handles,
 * changes the range and commits it via onBrushEnd([startMs, endMs]) - clamped to the
 * x domain, so the very right edge selects today.
 */
/**
 * @description Tick component rendering multi-line tick labels: the first line is
 * bold (e.g. "15 days ago"), the following lines in normal weight below it (e.g.
 * the date). Single-line labels render as before.
 */
function MultilineTick({ formattedTickValue = "", ...textProps }) {
    const lines = String(formattedTickValue).split("\n")
    return (
        <text {...textProps}>
            {lines.map((line, idx) => (
                <tspan
                    key={idx}
                    x={textProps.x}
                    dy={idx === 0 ? 0 : "1.2em"}
                    fontWeight={idx === 0 ? 600 : 400}
                >
                    {line}
                </tspan>
            ))}
        </text>
    )
}

/**
 * @description Estimates how many x axis ticks fit, based on the widest formatted tick
 * label across the domain (multi-line labels measured by their longest line), so the
 * labels never overlap regardless of the chart width and the window length.
 */
function getNumTicks(xScale, chartWidth, tickFormat) {
    const [domainStart, domainEnd] = xScale.domain()
    const samples = [domainStart, new Date((domainStart.valueOf() + domainEnd.valueOf()) / 2), domainEnd]
        .map((value) => String(tickFormat(value)))
    const longestLine = _.max(samples.flatMap((sample) => sample.split("\n").map((line) => line.length)))
    const estimatedLabelWidth = Math.max(longestLine * 7 + 70, 100)
    return Math.max(Math.floor(chartWidth / estimatedLabelWidth), 3)
}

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

    // drag state: { mode: "new" | "left" | "right", start, end } while dragging
    const dragRef = useRef(null)
    const [dragSelection, setDragSelection] = useState(null)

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

    const clampToDomain = (time) => {
        const [domainStart, domainEnd] = xScale.domain()
        return _.clamp(time, domainStart.valueOf(), domainEnd.valueOf())
    }

    const timeFromX = (event) => (
        xScale.invert(localPoint(event.target.ownerSVGElement, event).x - MARGINS.left).valueOf()
    )

    const handleMouseMove = (event) => {
        const time = clampToDomain(timeFromX(event))
        if (dragRef.current !== null) {
            if (dragRef.current.mode === "new") {
                setDragSelection([dragRef.current.start, time])
            } else if (dragRef.current.mode === "left") {
                setDragSelection([time, dragRef.current.end])
            } else if (dragRef.current.mode === "right") {
                setDragSelection([dragRef.current.start, time])
            } else if (dragRef.current.mode === "move") {
                // pan the whole selection: keep its duration, shift the start by the offset
                const [domainStart, domainEnd] = xScale.domain()
                const duration = dragRef.current.end - dragRef.current.start
                const maxStart = domainEnd.valueOf() - duration
                const newStart = _.clamp(time - dragRef.current.grabOffset, domainStart.valueOf(), maxStart)
                setDragSelection([newStart, newStart + duration])
            }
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

    const startDrag = (mode, start, end, grabOffset = 0) => {
        if (!_.isFunction(onBrushEnd)) return
        dragRef.current = { mode, start, end, grabOffset }
        setDragSelection([start, end])
    }

    const handleMouseDown = (event) => {
        startDrag("new", clampToDomain(timeFromX(event)), null)
    }

    const commitDrag = () => {
        if (dragRef.current === null) return
        const drag = dragRef.current
        const selection = dragSelection
        dragRef.current = null
        setDragSelection(null)
        if (!_.isArray(selection)) return
        const start = clampToDomain(Math.min(selection[0], selection[1]))
        const end = clampToDomain(Math.max(selection[0], selection[1]))
        if (end - start >= MIN_BRUSH_MS && _.isFunction(onBrushEnd)) {
            onBrushEnd([start, end])
        }
        void drag
    }

    const handleMouseLeave = () => {
        if (dragRef.current !== null) {
            // leaving the chart while dragging commits the current range instead
            // of silently dropping it
            commitDrag()
            return
        }
        hideTooltip()
    }

    const activeSelection = _.isArray(dragSelection) ? dragSelection : (_.isArray(selection) ? selection : null)

    return (
        <div ref={containerRef}>
            <SVG width={width} height={height} svgID="heartbeat-cumulative">
                <defs>
                    <clipPath id={clipPathId}>
                        <rect x={0} y={-MARGINS.top} width={chartWidth} height={chartHeight + MARGINS.top} />
                    </clipPath>
                </defs>
                <g
                    transform={`translate(${MARGINS.left}, ${MARGINS.top})`}
                    onMouseMove={handleMouseMove}
                    onMouseUp={commitDrag}
                    onMouseLeave={handleMouseLeave}
                >
                    <rect
                        x={0}
                        y={0}
                        width={chartWidth + MARGINS.right}
                        height={chartHeight}
                        fill="transparent"
                        onMouseDown={handleMouseDown}
                    />
                    {_.isArray(activeSelection) ? (
                        (() => {
                            const x0 = _.clamp(xScale(Math.min(...activeSelection)), 0, chartWidth)
                            const x1 = _.clamp(xScale(Math.max(...activeSelection)), 0, chartWidth)
                            const handleX = (x) => _.clamp(x - HANDLE_WIDTH / 2, 0, chartWidth - HANDLE_WIDTH)
                            return (
                                <g pointerEvents="none">
                                    <rect
                                        x={x0}
                                        y={0}
                                        width={Math.max(x1 - x0, 0)}
                                        height={chartHeight}
                                        fill={brushSelectionColor}
                                        opacity={0.12}
                                        stroke={brushSelectionColor}
                                        strokeOpacity={0.5}
                                        strokeWidth={1}
                                        style={_.isFunction(onBrushEnd) ? { pointerEvents: "all", cursor: "grab" } : undefined}
                                        onMouseDown={(event) => {
                                            if (!_.isFunction(onBrushEnd)) return
                                            event.stopPropagation()
                                            const start = Math.min(...activeSelection)
                                            const end = Math.max(...activeSelection)
                                            startDrag("move", start, end, clampToDomain(timeFromX(event)) - start)
                                        }}
                                    />
                                    {_.isFunction(onBrushEnd) ? ["left", "right"].map((side) => (
                                        <rect
                                            key={side}
                                            x={handleX(side === "left" ? x0 : x1)}
                                            y={0}
                                            width={HANDLE_WIDTH}
                                            height={chartHeight}
                                            fill={brushSelectionColor}
                                            opacity={0.55}
                                            rx={2}
                                            style={{ cursor: "ew-resize", pointerEvents: "all" }}
                                            onMouseDown={(event) => {
                                                event.stopPropagation()
                                                const start = Math.min(...activeSelection)
                                                const end = Math.max(...activeSelection)
                                                startDrag(side === "left" ? "left" : "right", start, end)
                                            }}
                                        />
                                    )) : null}
                                </g>
                            )
                        })()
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
                    <AxisLeft scale={yScale} tickFormat={(v) => abbreviateNumber(v)} pointerEvents="none" />
                    {(() => {
                        const nowX = xScale(Date.now())
                        return nowX >= 0 && nowX <= chartWidth ? (
                            <line
                                x1={nowX}
                                x2={nowX}
                                y1={0}
                                y2={chartHeight}
                                stroke="#666666"
                                strokeWidth={1.5}
                                strokeDasharray="4 3"
                                pointerEvents="none"
                            />
                        ) : null
                    })()}
                    <AxisBottom
                        top={chartHeight}
                        scale={xScale}
                        numTicks={getNumTicks(xScale, chartWidth, tickFormat)}
                        tickFormat={tickFormat}
                        tickComponent={MultilineTick}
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
