import React from 'react'
import { cn } from '../lib/utils.js'

export default function GlowGlass({ as: Tag = 'div', className, innerClassName, strong = false, subtle = false, selected = false, children, ...rest }) {
  return (
    <Tag
      className={cn(
        'glow-glass',
        strong && 'is-strong',
        subtle && 'subtle',
        selected && 'is-selected',
        className,
      )}
      {...rest}
    >
      <div className={cn('glow-inner', innerClassName)}>{children}</div>
    </Tag>
  )
}
