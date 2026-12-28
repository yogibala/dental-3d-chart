import { DentalChartSDK } from './components/DentalChartSDK';

export default function App() {
  return (
    <div style={{ minHeight: '100vh', padding: '18px', boxSizing: 'border-box', background: '#020617' }}>
      <DentalChartSDK
        clinicianId="NHRA-BH-40921"
        onExportClaim={(payload) => console.log('Bahrain Claim Payload:', payload)}
      />
    </div>
  );
}
