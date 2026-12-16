export function getVendorContacts(vendor) {
  if (Array.isArray(vendor?.vendor_details) && vendor.vendor_details.length) {
    return vendor.vendor_details.map((contact) => ({
      vendorName: contact?.vendor_name || contact?.name || '',
      email: contact?.vendor_email || contact?.email || contact?.email_address || '',
      mobileNumber: contact?.mobile_number || contact?.phone || contact?.phone_number || contact?.mobile || '',
    }))
  }

  return [
    {
      vendorName: vendor?.vendor_name || vendor?.name || '',
      email: vendor?.vendor_email || vendor?.email || vendor?.email_address || '',
      mobileNumber: vendor?.mobile_number || vendor?.phone || vendor?.phone_number || vendor?.mobile || '',
    },
  ]
}

export function buildVendorPayload({ contacts, companyName, location, status, user }) {
  return {
    vendor_details: contacts.filter((contact) => contact.vendorName.trim()).map((contact) => ({
      vendor_name: contact.vendorName.trim(),
      vendor_email: contact.email.trim(),
      mobile_number: contact.mobileNumber.trim(),
    })),
    vendor_company_name: companyName.trim(),
    location: location.trim(),
    status,
    user_id: user?.id ? String(user.id) : '',
    user_name: user?.name || '',
  }
}

export function extractVendors(data) {
  const source = Array.isArray(data)
    ? data
    : data?.vendors || data?.data?.vendors || data?.data || data?.items || data?.results || []

  if (Array.isArray(source)) return source
  return source && typeof source === 'object' ? [source] : []
}
