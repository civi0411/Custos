import { Image, type ImageStyle } from 'react-native'

const CUSTOS_LOGO = require('../../../assets/custos-logo.png')
const ASPECT_RATIO = 938 / 354

type Props = {
  size?: number
  color?: string
  style?: ImageStyle
}

/** Brand wordmark for Custos Mobile across iOS, Android, and Web. */
export function CustosLogo({ size = 24, style }: Props) {
  const width = Math.round(size * ASPECT_RATIO)
  return (
    <Image
      source={CUSTOS_LOGO}
      resizeMode="contain"
      accessibilityLabel="Custos"
      style={[{ width, height: size }, style]}
    />
  )
}

