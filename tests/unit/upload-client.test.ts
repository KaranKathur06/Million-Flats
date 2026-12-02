import { afterEach, describe, expect, it, jest } from '@jest/globals'
import { uploadToSignedUrl } from '@/lib/upload-client'

describe('signed upload diagnostics', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('does not log the signed URL when storage rejects an upload', async () => {
    const xhr = {
      upload: {},
      open: jest.fn(),
      setRequestHeader: jest.fn(),
      send: jest.fn(),
      status: 0,
      responseText: '',
      statusText: '',
      onload: null as ((event: ProgressEvent) => void) | null,
      onerror: null as ((event: ProgressEvent) => void) | null,
    }
    xhr.send.mockImplementation(() => {
      xhr.status = 403
      xhr.responseText = 'Access denied'
      xhr.onload?.(new ProgressEvent('load'))
    })
    jest.spyOn(global, 'XMLHttpRequest').mockImplementation(() => xhr as unknown as XMLHttpRequest)
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {})
    const signedUrl = 'https://storage.test/upload?signature=private-signature'

    await expect(uploadToSignedUrl(signedUrl, new File(['video'], 'reel.mp4', { type: 'video/mp4' })))
      .rejects.toThrow('Upload to storage failed. Please retry.')

    expect(consoleError).toHaveBeenCalledWith('[upload-client] upload_failed', { status: 403 })
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain('private-signature')
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain('Access denied')
  })
})
