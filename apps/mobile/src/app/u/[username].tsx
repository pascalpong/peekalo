import { useLocalSearchParams } from 'expo-router';
import { VisitorProfileScreen } from '../../components/profile-access';

export default function VisitedProfile() {
  const { username } = useLocalSearchParams<{ username?: string | string[] }>();
  return <VisitorProfileScreen key={typeof username === 'string' ? username : ''} username={typeof username === 'string' ? username : ''} />;
}
