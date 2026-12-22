import User from '../models/User.js';

export async function listUsersForMessaging(currentUserId) {
  return User.find(
    { _id: { $ne: currentUserId } },
    'name role companyName companyLogo profilePicture',
  );
}
