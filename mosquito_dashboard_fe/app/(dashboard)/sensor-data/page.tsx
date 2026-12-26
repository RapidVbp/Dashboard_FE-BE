import { redirect } from 'next/navigation'

// Sensor readings now live in a tab of the Data page.
export default function SensorDataRedirect() {
  redirect('/historical-data?tab=sensor')
}
