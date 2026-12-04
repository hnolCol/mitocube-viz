import { useMemo } from "react"
import PropTypes from "prop-types"
import _ from "lodash"
import { scaleTime, scaleSqrt } from "@visx/scale"
import { AxisBottom } from "@visx/axis"
import { SVG } from "../base/SVG"
import { useTooltip, useTooltipInPortal } from "@visx/tooltip"
import { localPoint } from "@visx/event"

const MARGINS = { left: 50, right: 40, top: 6, bottom: 25 }
const ROW_HEIGHT = 13
const BAR_HEIGHT = 3

const chartProps = {
    rows: PropTypes.array.isRequired,
    width: PropTypes.number,
    days: PropTypes.number,
    domain: PropTypes.arrayOf(PropTypes.number),
    windowStart: PropTypes.number,
    windowEnd: PropTypes.number,
    sizeBySampleCount: PropTypes.bool,
    colorOf: PropTypes.func,
    tickFormat: PropTypes.func,
    renderTooltip: PropTypes.func,
    formatValue: PropTypes.func,
    minRows: PropTypes.number
}

/**
 * @description Lane plot of state trajectories: one lane per entry (newest on top),
 * x axis is time ending today. Each state segment runs from the state-change date to
 * the next state change (or today) in the color returned by colorOf(state_tag), with
 * a circle marker at each state change, optionally sized by a numeric row value
 * (with a legend of representative circle sizes).
 * Hovering is handled with a single mouse listener on the svg: the hovered lane is
 * derived from the y axis coordinate (highlighting the lane with a grey background)
 * and the hovered time from the x coordinate, which is much faster than per-item
 * pointer events. The tooltip content is rendered by the renderTooltip render prop,
 * which receives { row, segment, time }.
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

export function HeartbeatLaneChart({
    rows = [],
    width = 900,
    days = 180,
    domain = undefined,
    windowStart: windowStartProp = undefined,
    windowEnd = undefined,
    sizeBySampleCount = false,
    colorOf = () => "#cfcfcf",
    tickFormat = (value) => value.toLocaleDateString(),
    renderTooltip = undefined,
    formatValue = (value) => String(value),
    minRows = undefined
}) {
    const {
        tooltipData, tooltipLeft, tooltipTop, tooltipOpen,
        showTooltip, hideTooltip
    } = useTooltip()
    const { containerRef, TooltipInPortal } = useTooltipInPortal({ detectBounds: true, scroll: true })

    const now = useMemo(() => Date.now(), [])
    const segmentEnd = _.isFinite(windowEnd) ? windowEnd : now
    // keep a minimum height (e.g. the unfiltered row count) so filtering rows in and
    // out does not make the chart jump - it only grows beyond the minimum
    const rowsHeight = Math.max(rows.length, _.isFinite(minRows) ? minRows : 0, 1) * ROW_HEIGHT
    const height = MARGINS.top + MARGINS.bottom + rowsHeight
    const chartWidth = Math.max(width - MARGINS.left - MARGINS.right, 100)
    const windowStart = _.isFinite(windowStartProp) ? windowStartProp : now - days * 86400000
    // right padding so today is pressed against the very right edge of the plot with
    // some breathing room for the markers and the last tick label
    const paddedWindowEnd = now + Math.max(days * 86400000 * 0.02, 2 * 86400000)

    const xScale = useMemo(() => scaleTime({
        domain: _.isArray(domain) && domain.length === 2 ? domain : [windowStart, paddedWindowEnd],
        range: [0, chartWidth]
    }), [chartWidth, domain, windowStart, paddedWindowEnd])

    const radiusScale = useMemo(() => {
        const maxValue = _.get(_.maxBy(rows, "value"), "value", 1)
        return scaleSqrt({ domain: [0, Math.max(maxValue, 1)], range: [3, 9] })
    }, [rows])

    const handleMouseMove = (event) => {
        const coords = localPoint(event.target.ownerSVGElement, event)
        const rowIdx = Math.floor((coords.y - MARGINS.top) / ROW_HEIGHT)
        if (rowIdx < 0 || rowIdx >= rows.length) {
            hideTooltip()
            return
        }
        const row = rows[rowIdx]
        const time = Math.min(xScale.invert(coords.x - MARGINS.left).valueOf(), segmentEnd)
        const segment = row.segments.find(
            (segment) => time >= Math.max(segment.start, windowStart) && time <= segment.end
        ) || null
        showTooltip({
            tooltipLeft: coords.x,
            tooltipTop: coords.y,
            tooltipData: { row, segment, time, rowIdx }
        })
    }

    const radiusLegendValues = useMemo(() => {
        const maxValue = _.get(_.maxBy(rows, "value"), "value", 1)
        return _.uniq([1, Math.max(Math.round(maxValue / 2), 2), Math.max(maxValue, 3)])
    }, [rows])

    return (
        <div ref={containerRef}>
            {radiusLegendValues.length > 0 ? (
                <div
                    className="flex center-items"
                    style={{
                        gap: "1rem", padding: "0.25rem 0.5rem", minHeight: "1.5rem",
                        opacity: sizeBySampleCount ? 1 : 0.35
                    }}
                >
                    <span style={{ color: "#999999", fontSize: "0.75rem" }}>Circle size = samples:</span>
                    {radiusLegendValues.map((value) => (
                        <span key={value} className="flex center-items" style={{ gap: "0.3rem" }}>
                            <span
                                style={{
                                    width: radiusScale(value) * 2,
                                    height: radiusScale(value) * 2,
                                    borderRadius: "50%",
                                    backgroundColor: "#484848",
                                    display: "inline-block"
                                }}
                            />
                            <span style={{ fontSize: "0.75rem" }}>{formatValue(value)}</span>
                        </span>
                    ))}
                </div>
            ) : null}
            <SVG width={width} height={height} svgID="heartbeat-lane">
                <g transform={`translate(${MARGINS.left}, ${MARGINS.top})`}>
                    <rect
                        x={0}
                        y={0}
                        width={chartWidth}
                        height={rowsHeight + MARGINS.bottom}
                        fill="transparent"
                        onMouseMove={handleMouseMove}
                        onMouseLeave={hideTooltip}
                    />
                    {tooltipOpen && _.isFinite(tooltipData?.rowIdx) ? (
                        <rect
                            x={0}
                            y={tooltipData.rowIdx * ROW_HEIGHT - (ROW_HEIGHT - BAR_HEIGHT) / 2}
                            width={chartWidth}
                            height={ROW_HEIGHT}
                            fill="#ececec"
                            rx={2}
                            pointerEvents="none"
                        />
                    ) : null}
                    {rows.map((row, rowIdx) => {
                        const y = rowIdx * ROW_HEIGHT
                        const barY = y + (ROW_HEIGHT - BAR_HEIGHT) / 2
                        const cy = y + ROW_HEIGHT / 2
                        const radius = sizeBySampleCount && _.isFinite(row.value)
                            ? radiusScale(row.value)
                            : 3.5
                        return (
                            <g key={row.key}>
                                {row.segments.map((segment, segmentIdx) => {
                                    const x0 = xScale(Math.max(segment.start, windowStart))
                                    const x1 = xScale(Math.min(segment.end, segmentEnd))
                                    if (x1 <= 0 || x0 >= chartWidth) return null
                                    return (
                                        <rect
                                            key={`${row.key}-${segmentIdx}`}
                                            x={Math.max(x0, 0)}
                                            y={barY}
                                            width={Math.max(Math.min(x1, chartWidth) - Math.max(x0, 0), 1)}
                                            height={BAR_HEIGHT}
                                            rx={1.5}
                                            fill={colorOf(segment.state_tag)}
                                            opacity={segment.faded ? 0.4 : 1}
                                            pointerEvents="none"
                                        />
                                    )
                                })}
                                {row.markers.map((marker, markerIdx) => {
                                    const cx = xScale(marker.since)
                                    if (cx < 0 || cx > chartWidth) return null
                                    return (
                                        <circle
                                            key={`${row.key}-marker-${markerIdx}`}
                                            cx={cx}
                                            cy={cy}
                                            r={radius}
                                            fill={colorOf(marker.state_tag)}
                                            stroke="#ffffff"
                                            strokeWidth={0.6}
                                            opacity={marker.faded ? 0.5 : 1}
                                            pointerEvents="none"
                                        />
                                    )
                                })}
                            </g>
                        )
                    })}
                    {(() => {
                        const nowX = xScale(Date.now())
                        return nowX >= 0 && nowX <= chartWidth ? (
                            <line
                                x1={nowX}
                                x2={nowX}
                                y1={0}
                                y2={rowsHeight}
                                stroke="#666666"
                                strokeWidth={1.5}
                                strokeDasharray="4 3"
                                pointerEvents="none"
                            />
                        ) : null
                    })()}
                    <AxisBottom
                        top={rowsHeight}
                        scale={xScale}
                        numTicks={getNumTicks(xScale, chartWidth, tickFormat)}
                        tickFormat={tickFormat}
                        tickComponent={MultilineTick}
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

HeartbeatLaneChart.propTypes = chartProps
