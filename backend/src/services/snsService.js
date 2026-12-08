import { ListTopicsCommand, PublishCommand } from '@aws-sdk/client-sns';
import { awsConfig, snsClient } from '../config/awsConfig.js';

let cachedTopicArn = awsConfig.snsTopicArn || '';

/**
 * Resolve the CloudScale SNS topic ARN from env or AWS ListTopics discovery.
 */
export async function resolveSnsTopicArn() {
  if (cachedTopicArn) {
    return cachedTopicArn;
  }

  if (awsConfig.simulateAws) {
    return '';
  }

  try {
    let nextToken;
    do {
      const response = await snsClient.send(
        new ListTopicsCommand(nextToken ? { NextToken: nextToken } : {})
      );
      const match = (response.Topics || []).find((t) =>
        t.TopicArn?.endsWith(`:${awsConfig.snsTopicName}`)
      );
      if (match?.TopicArn) {
        cachedTopicArn = match.TopicArn;
        console.log(`[SNS Service] Discovered SNS Topic ARN: ${cachedTopicArn}`);
        return cachedTopicArn;
      }
      nextToken = response.NextToken;
    } while (nextToken);
  } catch (err) {
    console.warn(`[SNS Service] Topic discovery warning: ${err.message}`);
  }

  return '';
}

/**
 * Publish a formatted alert to the CloudScale AWS SNS topic.
 * Never throws so caller API flows stay resilient even when offline or unconfigured.
 */
export async function publishSnsAlert({ subject, message, details = {} }) {
  const safeSubject = (subject || '[CloudScale ALERT] Infrastructure Notification')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 99);

  const detailLines = Object.entries(details)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `- ${key}: ${value}`);

  const formattedBody = [
    'CloudScale Automated Infrastructure Notification',
    '================================================',
    message || '',
    ...(detailLines.length ? ['', 'Telemetry Snapshot:', ...detailLines] : []),
    '',
    `Region: ${awsConfig.region}`,
    `Timestamp (UTC): ${new Date().toISOString()}`
  ].join('\n');

  if (awsConfig.simulateAws) {
    return {
      delivered: false,
      simulated: true,
      subject: safeSubject,
      message: 'SNS alert formatted in local simulation mode (SIMULATE_AWS=true).'
    };
  }

  const topicArn = await resolveSnsTopicArn();
  if (!topicArn) {
    return {
      delivered: false,
      simulated: false,
      subject: safeSubject,
      error: `SNS topic "${awsConfig.snsTopicName}" not found yet. Apply 02-compute Terraform first.`
    };
  }

  try {
    const result = await snsClient.send(
      new PublishCommand({
        TopicArn: topicArn,
        Subject: safeSubject,
        Message: formattedBody
      })
    );

    console.log(`[SNS Service] Published "${safeSubject}" (MessageId: ${result.MessageId})`);
    return {
      delivered: true,
      simulated: false,
      topicArn,
      messageId: result.MessageId,
      subject: safeSubject,
      message: `SNS alert published to ${awsConfig.snsTopicName} (MessageId: ${result.MessageId})`
    };
  } catch (err) {
    console.warn(`[SNS Service] Publish failed: ${err.message}`);
    return {
      delivered: false,
      simulated: false,
      topicArn,
      subject: safeSubject,
      error: err.message
    };
  }
}

/**
 * Dispatch an on-demand test alert carrying live CloudScale summary telemetry.
 */
export async function sendTestAlertNotification(summary = {}) {
  const cpu = summary.avgCpuPercent ?? 0;
  const healthy = summary.healthyInstances ?? 0;
  const total = summary.totalInstances ?? 0;
  const rps = summary.requestsPerSecond ?? 0;
  const mem = summary.memory?.usedPercent ?? 0;

  return publishSnsAlert({
    subject: `[CloudScale ALERT] Test Notification - CPU ${cpu}% (${healthy}/${total} Healthy)`,
    message:
      'This is an on-demand verification alert triggered from the CloudScale Admin Control Plane. Your AWS SNS real-time email notification pipeline is active.',
    details: {
      Availability: `${summary.availabilityStatus || 'Healthy'} (${summary.availabilityPercent ?? 100}%)`,
      'Healthy Nodes': `${healthy} / ${total}`,
      'Desired Capacity': summary.desiredCapacity ?? total,
      'Average CPU': `${cpu}%`,
      'Memory Usage': `${mem}%`,
      Throughput: `${rps} RPS`
    }
  });
}
