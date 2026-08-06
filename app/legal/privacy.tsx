import { LegalDocumentScreen } from '@/src/components/LegalDocumentScreen';
import { privacySections } from '@/src/legal/content';

export default function PrivacyScreen() {
  return <LegalDocumentScreen title="Privacy Policy" sections={privacySections} />;
}
