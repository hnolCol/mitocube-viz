import { useMemo } from "react"
import PropTypes from "prop-types"
import _ from "lodash"
import { scaleTime, scaleLinear } from "@visx/scale"
import { AxisBottom, AxisLeft } from "@visx/axis"
import { SVG } from "../base/SVG"
import { useTooltip, useTooltipInPortal } from "@visx/tooltip"
import { localPoint } from "@visx/event"
import { abbreviateNumber } from "../../transforms/numbers"

const MARGINS = { left: 50, right: 12, top: 10, bottom: 25 }

/**
 * @description Stacked area chart of the number of entries per category (e.g. submissions
 * per state) per day, stacked bottom-up in the order of stateOrder. colors come from
 * colorOf(state_tag). Hovering a band opens a tooltip whose content is rendered by the
 * renderTooltip render prop.
 */
export function HeartbeatCumulativeChart({
    cumulative = [],
    width = 900,
    height = 260,
    domain = undefined,
    stateOrder = [],
    colorOf = () => "#cfcfcf",
    tickFormat = (value) => value.toLocaleDateString(),
    renderTooltip = undefined
}) {
    const {
        tooltipData, tooltipLeft, tooltipTop, tooltipOpen,
        showTooltip, hideTooltip
    } = useTooltip()
    const { containerRef, TooltipInPortal } = useTooltipInPortal({ detectBounds: true, scroll: true })

    const chartWidth = Math.max(width - MARGINS.left - MARGINS.right, 100)
    const chartHeight = Math.max(height - MARGINS.top - MARGINS.bottom, 50)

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
        return { state_tag, d, values: cum.map((row) => row[stateIdx]) }
    }), [cum, cumulative, stateOrder, xScale, yScale])

    const handleHover = (event, state_tag) => {
        const coords = localPoint(event.target.ownerSVGElement, event)
        const dateValue = xScale.invert(coords.x - MARGINS.left).valueOf()
        const nearest = _.minBy(cumulative, (row) => Math.abs(row.date - dateValue))
        showTooltip({
            tooltipLeft: coords.x,
            tooltipTop: coords.y,
            tooltipData: nearest ? { ...nearest, state_tag } : null
        })
    }

    return (
        <div ref={containerRef}>
            <SVG width={width} height={height} svgID="heartbeat-cumulative">
                <g transform={`translate(${MARGINS.left}, ${MARGINS.top})`}>
                    {paths.map(({ state_tag, d }) => (
                        <path
                            key={state_tag}
                            d={d}
                            fill={colorOf(state_tag)}
                            opacity={0.85}
                            onMouseMove={(event) => handleHover(event, state_tag)}
                            onMouseLeave={hideTooltip}
                            style={{ cursor: "pointer" }}
                        />
                    ))}
                    <AxisLeft scale={yScale} tickFormat={(v) => abbreviateNumber(v)} />
                    <AxisBottom
                        top={chartHeight}
                        scale={xScale}
                        numTicks={Math.max(Math.floor(chartWidth / 130), 3)}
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

HeartbeatCumulativeChart.propTypes = {
    cumulative: PropTypes.array.isRequired,
    width: PropTypes.number,
    height: PropTypes.number,
    domain: PropTypes.arrayOf(PropTypes.number),
    stateOrder: PropTypes.array,
    colorOf: PropTypes.func,
    tickFormat: PropTypes.func,
    renderTooltip: PropTypes.func
}
