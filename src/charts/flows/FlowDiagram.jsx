import { useMemo, useState } from "react"
import PropTypes from "prop-types"
import _ from "lodash"

const NODE_WIDTH = 14
const MAX_NODE_HEIGHT = 220
const LINK_OPACITY = 0.35
const LINK_HOVER_OPACITY = 0.6
const GHOST_OPACITY = 0.12
const MIN_LABEL_LINK_WIDTH = 10

const chartProps = {
    nodes: PropTypes.arrayOf(PropTypes.shape({
        key: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
        label: PropTypes.string,
        sublabel: PropTypes.string,
        color: PropTypes.string
    })).isRequired,
    links: PropTypes.arrayOf(PropTypes.shape({
        from: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
        to: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
        value: PropTypes.number,
        label: PropTypes.string,
        dashed: PropTypes.bool,
        color: PropTypes.string
    })).isRequired,
    width: PropTypes.number,
    height: PropTypes.number,
    renderTooltip: PropTypes.func
}

/**
 * @description Generic alluvial flow diagram (Sankey) of state flows, built with plain
 * SVG on the visx stack (no dedicated sankey dependency). One column per node (given
 * order, left to right), one ribbon per link: the ribbon width is proportional to the
 * link value, ribbons are stacked on the node edges (outgoing on the right, incoming on
 * the left). Links to an earlier column (e.g. re-work) are drawn as backward ribbons,
 * dashed links (e.g. an entry source) are drawn as outlined ribbons. Hovering a ribbon
 * highlights it and dims the others; the tooltip content is rendered by the renderTooltip
 * render prop, which receives the hovered link and its band.
 * @param {Object} props
 * @param {Array} props.nodes - The nodes in column order: {key, label, sublabel, color}.
 * @param {Array} props.links - The links: {from, to, value, label, dashed, color}.
 * @param {Number} [props.width] - The width of the chart (default 900).
 * @param {Number} [props.height] - The height of the chart (default 420).
 * @param {Function} [props.renderTooltip] - Render prop for the hovered link: ({link, band}) => JSX.
 */
export function AlluvialFlowChart({
    nodes = [],
    links = [],
    width = 900,
    height = 420,
    renderTooltip = undefined
}) {

    const nodeKeys = useMemo(() => nodes.map((node) => node.key), [nodes])
    const nodeByKey = useMemo(() => _.keyBy(nodes, "key"), [nodes])
    const columnIndexOf = useMemo(() => {
        const index = {}
        nodeKeys.forEach((key, idx) => { index[key] = idx })
        return index
    }, [nodeKeys])

    const layout = useMemo(() => {
        const numberColumnGaps = Math.max(nodeKeys.length - 1, 1)
        const columnWidth = (width - NODE_WIDTH) / numberColumnGaps
        const incoming = {}
        const outgoing = {}
        links.forEach((link) => {
            outgoing[link.from] = (outgoing[link.from] || 0) + link.value
            incoming[link.to] = (incoming[link.to] || 0) + link.value
        })
        const totalOf = (key) => Math.max(outgoing[key] || 0, incoming[key] || 0)
        const maxTotal = _.max(_.map(nodeKeys, totalOf)) || 1
        const scale = maxTotal > 0 ? MAX_NODE_HEIGHT / maxTotal : 1
        const nodeLayout = {}
        nodeKeys.forEach((key) => {
            const total = totalOf(key)
            const nodeHeight = Math.max(total * scale, 4)
            nodeLayout[key] = {
                key,
                x: columnIndexOf[key] * columnWidth,
                width: NODE_WIDTH,
                height: nodeHeight,
                y: (height - nodeHeight) / 2,
                total,
                inOffset: 0,
                outOffset: 0
            }
        })
        // stack the ribbons on the node edges: outgoing on the right edge, incoming on
        // the left edge, ordered by the target/source column so the diagram stays tidy
        const sortedLinks = _.sortBy(links, [(l) => columnIndexOf[l.to], (l) => columnIndexOf[l.from]])
        const bands = sortedLinks.map((link) => {
            const source = nodeLayout[link.from]
            const target = nodeLayout[link.to]
            const linkHeight = Math.max(link.value * scale, 1)
            const band = {
                link,
                sx: source.x + source.width,
                sy0: source.y + source.outOffset,
                tx: target.x,
                ty0: target.y + target.inOffset,
                height: linkHeight
            }
            source.outOffset += linkHeight
            target.inOffset += linkHeight
            return band
        })
        return { nodes: _.values(nodeLayout), bands }
    }, [links, nodeKeys, columnIndexOf, width, height])

    const [hovered, setHovered] = useState(null)

    const linkPath = (band) => {
        const { sx, sy0, tx, ty0, height: linkHeight } = band
        const sy1 = sy0 + linkHeight
        const ty1 = ty0 + linkHeight
        const dx = Math.max((tx - sx) / 2, 20)
        return `M ${sx},${sy0} C ${sx + dx},${sy0} ${tx - dx},${ty0} ${tx},${ty0} `
            + `L ${tx},${ty1} C ${tx - dx},${ty1} ${sx + dx},${sy1} ${sx},${sy1} Z`
    }

    const hoveredBand = hovered !== null ? layout.bands[hovered] : null

    return (
        <div style={{ position: "relative" }}>
            <svg width={width} height={height} style={{ display: "block", maxWidth: "100%" }}>
                {layout.bands.map((band, idx) => {
                    const color = band.link.color || _.get(nodeByKey, [band.link.to, "color"], "#9e9e9e")
                    const isDashed = band.link.dashed === true
                    const isHovered = hovered === idx
                    return <g key={`flow-link-${idx}`}
                        onMouseEnter={() => setHovered(idx)}
                        onMouseLeave={() => setHovered(null)}
                        style={{ cursor: "pointer" }}>
                        <path
                            d={linkPath(band)}
                            fill={isDashed ? "none" : color}
                            stroke={isDashed ? color : "none"}
                            strokeWidth={isDashed ? 1.5 : 0}
                            strokeDasharray={isDashed ? "6 4" : undefined}
                            opacity={hovered === null || isHovered ? (isDashed ? LINK_HOVER_OPACITY : LINK_OPACITY) : GHOST_OPACITY}
                        />
                        {_.isString(band.link.label) && band.height >= MIN_LABEL_LINK_WIDTH ? (
                            <text
                                x={(band.sx + band.tx) / 2}
                                y={(band.sy0 + band.ty0) / 2 + band.height / 2}
                                textAnchor="middle"
                                fontSize={11}
                                fill="#333333"
                                pointerEvents="none"
                            >
                                {band.link.label}
                            </text>
                        ) : null}
                    </g>
                })}
                {layout.nodes.map((node) => {
                    const props = _.get(nodeByKey, [node.key], {})
                    return <g key={`flow-node-${node.key}`}>
                        <rect
                            x={node.x} y={node.y} width={node.width} height={node.height}
                            rx={4} fill={props.color || "#9e9e9e"}
                        />
                        {_.isString(props.label) ? (
                            <text
                                x={node.x + node.width / 2}
                                y={node.y - 8}
                                textAnchor="middle"
                                fontSize={12}
                                fontWeight={600}
                                fill="#333333"
                            >
                                {props.label}
                            </text>
                        ) : null}
                        {_.isString(props.sublabel) ? (
                            <text
                                x={node.x + node.width / 2}
                                y={node.y + node.height + 14}
                                textAnchor="middle"
                                fontSize={11}
                                fill="#666666"
                            >
                                {props.sublabel}
                            </text>
                        ) : null}
                    </g>
                })}
            </svg>
            {hoveredBand && _.isFunction(renderTooltip) ? (
                <div style={{
                    position: "absolute",
                    left: Math.min((hoveredBand.sx + hoveredBand.tx) / 2 + 20, width - 240),
                    top: 8,
                    background: "#ffffff",
                    borderRadius: "3px",
                    padding: "0.5rem 0.75rem",
                    boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
                    fontSize: "0.8rem",
                    pointerEvents: "none",
                    minWidth: "220px"
                }}>
                    {renderTooltip({ link: hoveredBand.link, band: hoveredBand })}
                </div>
            ) : null}
        </div>
    )
}

AlluvialFlowChart.propTypes = chartProps
