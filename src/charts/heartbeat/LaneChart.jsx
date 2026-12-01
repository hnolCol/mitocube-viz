import { useMemo } from "react"
import PropTypes from "prop-types"
import _ from "lodash"
import { scaleTime, scaleSqrt } from "@visx/scale"
import { AxisBottom } from "@visx/axis"
import { SVG } from "../base/SVG"
import { useTooltip, useTooltipInPortal } from "@visx/tooltip"
import { localPoint } from "@visx/event"

const MARGINS = { left: 12, right: 12, top: 6, bottom: 25 }
const ROW_HEIGHT = 16

const segmentProps = {
    rows: PropTypes.array.isRequired,
    width: PropTypes.number,
    days: PropTypes.number,
    sizeBySampleCount: PropTypes.bool,
    colorOf: PropTypes.func,
    tickFormat: PropTypes.func,
    renderTooltip: PropTypes.func
}

/**
 * @description Lane plot of state trajectories: one lane per entry (newest on top),
 * x axis is time ending today. Each state segment runs from the state-change date to
 * the next state change (or today) in the color returned by colorOf(state_tag), with
 * a circle marker at each state change, optionally sized by a numeric row value.
 * Hovering a segment or marker opens a tooltip whose content is rendered by the
 * renderTooltip render prop.
 */
export function HeartbeatLaneChart({
    rows = [],
    width = 900,
    days = 180,
    sizeBySampleCount = false,
    colorOf = () => "#cfcfcf",
    tickFormat = (value) => value.toLocaleDateString(),
    renderTooltip = undefined
}) {
    const {
        tooltipData, tooltipLeft, tooltipTop, tooltipOpen,
        showTooltip, hideTooltip
    } = useTooltip()
    const { containerRef, TooltipInPortal } = useTooltipInPortal({ detectBounds: true, scroll: true })

    const now = useMemo(() => Date.now(), [])
    const height = MARGINS.top + MARGINS.bottom + Math.max(rows.length, 1) * ROW_HEIGHT
    const chartWidth = Math.max(width - MARGINS.left - MARGINS.right, 100)
    const windowStart = now - days * 86400000

    const xScale = useMemo(() => scaleTime({
        domain: [windowStart, now],
        range: [0, chartWidth]
    }), [chartWidth, now, windowStart])

    const radiusScale = useMemo(() => {
        const maxSamples = _.get(_.maxBy(rows, "value"), "value", 1)
        return scaleSqrt({ domain: [0, Math.max(maxSamples, 1)], range: [3, 9] })
    }, [rows])

    const handleHover = (event, datum) => {
        const coords = localPoint(event.target.ownerSVGElement, event)
        showTooltip({
            tooltipLeft: coords.x,
            tooltipTop: coords.y,
            tooltipData: datum
        })
    }

    return (
        <div ref={containerRef}>
            <SVG width={width} height={height} svgID="heartbeat-lane">
                <g transform={`translate(${MARGINS.left}, ${MARGINS.top})`}>
                    {rows.map((row, rowIdx) => {
                        const y = rowIdx * ROW_HEIGHT
                        const barHeight = ROW_HEIGHT - 5
                        const cy = y + barHeight / 2
                        const radius = sizeBySampleCount && _.isFinite(row.value)
                            ? radiusScale(row.value)
                            : 3.5
                        return (
                            <g key={row.key}>
                                {row.segments.map((segment, segmentIdx) => {
                                    const x0 = xScale(Math.max(segment.start, windowStart))
                                    const x1 = xScale(Math.min(segment.end, now))
                                    return (
                                        <rect
                                            key={`${row.key}-${segmentIdx}`}
                                            x={x0}
                                            y={y}
                                            width={Math.max(x1 - x0, 1)}
                                            height={barHeight}
                                            rx={2}
                                            fill={colorOf(segment.state_tag)}
                                            opacity={segment.faded ? 0.4 : 1}
                                            onMouseMove={(event) => handleHover(event, { ...segment, row })}
                                            onMouseLeave={hideTooltip}
                                            style={{ cursor: "pointer" }}
                                        />
                                    )
                                })}
                                {row.markers.map((marker, markerIdx) => (
                                    <circle
                                        key={`${row.key}-marker-${markerIdx}`}
                                        cx={xScale(marker.since)}
                                        cy={cy}
                                        r={radius}
                                        fill={colorOf(marker.state_tag)}
                                        stroke="#ffffff"
                                        strokeWidth={0.8}
                                        opacity={marker.faded ? 0.5 : 1}
                                        onMouseMove={(event) => handleHover(event, { ...marker, row })}
                                        onMouseLeave={hideTooltip}
                                        style={{ cursor: "pointer" }}
                                    />
                                ))}
                            </g>
                        )
                    })}
                    <AxisBottom
                        top={Math.max(rows.length, 1) * ROW_HEIGHT}
                        scale={xScale}
                        numTicks={Math.max(Math.floor(chartWidth / 90), 3)}
                        tickFormat={tickFormat}
                    />
                </g>
            </SVG>
            {tooltipOpen && tooltipData ? (
                <TooltipInPortal top={tooltipTop} left={tooltipLeft} style={{ zIndex: 1000 }}>
                    {_.isFunction(renderTooltip) ? renderTooltip(tooltipData) : null}
                </TooltipInPortal>
            ) : null}
        </div>
    )
}

HeartbeatLaneChart.propTypes = segmentProps
