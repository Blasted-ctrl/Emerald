import { useRouter } from 'expo-router';
import { Compass } from 'lucide-react-native';

import { Button, Card, EmptyState, Screen } from '@/components/ui';

export default function NotFound() {
  const router = useRouter();
  return (
    <Screen title="Not found">
      <Card>
        <EmptyState
          icon={Compass}
          title="This page does not exist"
          body="The link may point to something that was deleted."
          action={<Button label="Go to Overview" variant="primary" onPress={() => router.replace('/')} />}
        />
      </Card>
    </Screen>
  );
}
